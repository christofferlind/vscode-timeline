import * as assert from 'assert';
import type * as vscode from 'vscode';
import type { ContributedTimelineData, ShowResourcesOptions, ShowResourcesResult, TimelineDataProvider } from '../../services/apiTypes.js';
import type { CancellationSource } from '../../services/timelineApiCore.js';
import { createTimelineApiCore } from '../../services/timelineApiCore.js';
import type { TimeRange, TimelineData, TimelineItem } from '../../shared/timelineTypes.js';
import type { SetDataOptions, TimelineControllerOptions } from '../../timeline/timelineController.js';
import { TimelineController } from '../../timeline/timelineController.js';
interface FakeSource extends CancellationSource { cancelCalls: number; disposeCalls: number; }
interface Deferred<T> { promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void; }
interface HarnessOptions {
    controller?: TimelineController; createCancellationSource?: () => CancellationSource;
    reveal?: () => Thenable<void>; log?: (message: string) => void;
}
class ThrowingSetDataController extends TimelineController {
    override setData(_data: TimelineData, _options?: SetDataOptions): void { throw new Error('apply boom'); }
}
function createCancellationFactory(): { sources: FakeSource[]; create: () => CancellationSource } {
    const sources: FakeSource[] = [];
    const create = (): CancellationSource => {
        const fakeToken = { isCancellationRequested: false };
        const source: FakeSource = {
            token: fakeToken as unknown as vscode.CancellationToken, cancelCalls: 0, disposeCalls: 0,
            cancel(): void { source.cancelCalls += 1; fakeToken.isCancellationRequested = true; },
            dispose(): void { source.disposeCalls += 1; }
        };
        sources.push(source);
        return source;
    };
    return { sources, create };
}
function createDeferred<T>(): Deferred<T> {
    let resolveFn: (value: T) => void = () => undefined;
    let rejectFn: (error: unknown) => void = () => undefined;
    const promise = new Promise<T>((resolve, reject) => { resolveFn = resolve; rejectFn = reject; });
    return { promise, resolve: resolveFn, reject: rejectFn };
}
function createData(overrides: Partial<TimelineData> = {}): TimelineData {
    const item = (id: string, start: number, end: number): TimelineItem => ({ id, label: id, lane: 'Lane A', start, end });
    return { id: 'trace-1', title: 'Trace One', sourceKind: 'selection', domain: { start: 0, end: 10 },
        items: [item('a', 1, 2), item('b', 3, 4), item('c', 5, 6)], ...overrides };
}
function createController(overrides: Partial<TimelineControllerOptions> = {}): TimelineController {
    return new TimelineController({ initialData: createData(), ...overrides });
}
function createHarness(options: HarnessOptions = {}) {
    const factory = createCancellationFactory();
    const controller = options.controller ?? createController();
    const messages: string[] = [];
    let revealCalls = 0;
    const handle = createTimelineApiCore({
        controller,
        createCancellationSource: options.createCancellationSource ?? factory.create,
        reveal: (): Thenable<void> => {
            revealCalls += 1;
            return options.reveal === undefined ? Promise.resolve() : options.reveal();
        },
        log: options.log ?? ((message: string): void => { messages.push(message); })
    });
    return { api: handle.api, handle, controller, sources: factory.sources, messages, getRevealCalls: (): number => revealCalls };
}
function uri(value: string): vscode.Uri {
    return { toString: (): string => value } as unknown as vscode.Uri;
}
function createProvider(overrides: Partial<TimelineDataProvider> = {}): TimelineDataProvider {
    return { id: 'test.provider', displayName: 'Test Provider',
        canHandle: () => true, provideData: () => ({ items: [{ start: 0, end: 1 }] }), ...overrides };
}
function createDeferredProvider() {
    const deferred = createDeferred<ContributedTimelineData>(); const started = createDeferred<void>();
    const provider = createProvider({ provideData: () => { started.resolve(undefined); return deferred.promise; } });
    return { provider, deferred, started: started.promise };
}
function createThrowingGetter(object: Record<string, unknown>, property: string): void {
    Object.defineProperty(object, property, { configurable: true, enumerable: true,
        get(): never { throw new Error(`${property} failed`); } });
}
function throwsMessage(action: () => unknown, message: string): void {
    let thrown: unknown;
    try {
        action();
    } catch (error) {
        thrown = error;
    }
    assert.ok(thrown instanceof Error);
    assert.strictEqual(thrown.message, message);
}
function shownData(result: ShowResourcesResult): TimelineData {
    assert.strictEqual(result.status, 'shown');
    if (result.status !== 'shown') {
        throw new Error('expected shown result');
    }
    return result.data;
}
suite('Timeline API core provider lifecycle', () => {
    test('orders providers, returns fresh snapshots, and keeps data on unregister', () => {
        const { api, controller } = createHarness();
        const first = api.registerDataProvider(createProvider({ id: ' one ', displayName: ' One ' }));
        api.registerDataProvider(createProvider({ id: 'two', displayName: 'Two' }));
        const expected = [{ id: 'one', displayName: 'One' }, { id: 'two', displayName: 'Two' }];
        assert.deepStrictEqual(api.getDataProviders(), expected);
        const snapshot = api.getDataProviders(); const mutable = snapshot as Array<{ id: string; displayName: string }>;
        mutable[0].id = 'changed'; mutable.pop();
        const fresh = api.getDataProviders();
        assert.notStrictEqual(snapshot, fresh); assert.notStrictEqual(snapshot[0], fresh[0]);
        assert.deepStrictEqual(fresh, expected);
        const before = api.getData(); first.dispose();
        assert.deepStrictEqual(api.getDataProviders(), [{ id: 'two', displayName: 'Two' }]);
        assert.strictEqual(api.getData(), before); assert.strictEqual(controller.getData(), before);
    });
    test('notifies provider listeners synchronously with fresh snapshots and stops on dispose', () => {
        const { api } = createHarness();
        const firstSeen: string[][] = []; const secondSeen: string[][] = [];
        let secondSnapshot: readonly { id: string; displayName: string }[] | undefined;
        const firstSub = api.onDidChangeDataProviders((providers) => {
            firstSeen.push(providers.map((p) => `${p.id}:${p.displayName}`));
            const mutable = providers as Array<{ id: string; displayName: string }>;
            mutable[0].id = 'mutated'; mutable.push({ id: 'extra', displayName: 'Extra' });
        });
        const secondSub = api.onDidChangeDataProviders((providers) => {
            secondSeen.push(providers.map((p) => `${p.id}:${p.displayName}`));
            if (secondSnapshot === undefined) { secondSnapshot = providers; }
        });
        const registration = api.registerDataProvider(createProvider({ id: 'p', displayName: 'P' }));
        assert.deepStrictEqual(firstSeen, [['p:P']]); assert.deepStrictEqual(secondSeen, [['p:P']]);
        assert.deepStrictEqual(secondSnapshot, [{ id: 'p', displayName: 'P' }]);
        assert.notStrictEqual(secondSnapshot, api.getDataProviders()); registration.dispose();
        assert.deepStrictEqual(firstSeen, [['p:P'], []]); assert.deepStrictEqual(secondSeen, [['p:P'], []]);
        firstSub.dispose(); secondSub.dispose();
        api.registerDataProvider(createProvider({ id: 'q', displayName: 'Q' }));
        assert.deepStrictEqual(firstSeen, [['p:P'], []]); assert.deepStrictEqual(secondSeen, [['p:P'], []]);
    });
    test('rejects invalid and duplicate providers with exact messages without state or events', () => {
        const { api } = createHarness();
        api.registerDataProvider(createProvider({ id: 'seed', displayName: 'Seed' }));
        let events = 0;
        api.onDidChangeDataProviders(() => { events += 1; });
        const p = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
            id: 'p', displayName: 'P', canHandle: () => true, provideData: () => ({ items: [] }), ...overrides });
        const throwing = (property: string, object: Record<string, unknown> = p()): Record<string, unknown> => {
            createThrowingGetter(object, property); return object; };
        const noId = { displayName: 'P', canHandle: () => true, provideData: () => ({ items: [] }) };
        const objectMsg = 'Timeline data provider must be an object.';
        const idMsg = 'Timeline data provider requires a non-empty id.';
        const nameMsg = 'Timeline data provider requires a non-empty displayName.';
        const canMsg = 'Timeline data provider requires a canHandle function.';
        const provideMsg = 'Timeline data provider requires a provideData function.';
        const cases: Array<[unknown, string]> = [
            [null, objectMsg], [undefined, objectMsg], ['text', objectMsg], [42, objectMsg], [true, objectMsg],
            [[], objectMsg], [[{}], objectMsg], [noId, idMsg], [p({ id: undefined }), idMsg],
            [p({ id: '' }), idMsg], [p({ id: '  ' }), idMsg], [p({ id: 42 }), idMsg], [p({ id: null }), idMsg],
            [throwing('id'), idMsg], [p({ displayName: undefined }), nameMsg], [p({ displayName: '' }), nameMsg],
            [p({ displayName: '  ' }), nameMsg], [p({ displayName: 42 }), nameMsg], [throwing('displayName'), nameMsg],
            [p({ canHandle: undefined }), canMsg], [p({ canHandle: 42 }), canMsg], [p({ canHandle: null }), canMsg],
            [throwing('canHandle'), canMsg], [p({ provideData: undefined }), provideMsg],
            [p({ provideData: 42 }), provideMsg], [throwing('provideData'), provideMsg]
        ];
        for (const [provider, message] of cases) {
            throwsMessage(() => api.registerDataProvider(provider as TimelineDataProvider), message);
            assert.strictEqual(events, 0);
            assert.deepStrictEqual(api.getDataProviders(), [{ id: 'seed', displayName: 'Seed' }]);
        }
        api.registerDataProvider(createProvider({ id: ' p ', displayName: ' First ' })); events = 0;
        const duplicate = 'Timeline data provider "p" is already registered.';
        throwsMessage(() => api.registerDataProvider(createProvider({ id: 'p' })), duplicate);
        throwsMessage(() => api.registerDataProvider(createProvider({ id: ' p ' })), duplicate);
        assert.strictEqual(events, 0);
        const upper = api.registerDataProvider(createProvider({ id: 'P', displayName: 'Upper' }));
        assert.strictEqual(events, 1); upper.dispose(); assert.strictEqual(events, 2);
    });
    test('isolates throwing listeners, returns idempotent disposers, and ignores old disposers', () => {
        const { api, messages } = createHarness();
        api.onDidChangeDataProviders(() => { throw new Error('listener boom'); });
        let remaining = 0;
        api.onDidChangeDataProviders(() => { remaining += 1; });
        let registration: vscode.Disposable = { dispose(): void { return; } };
        assert.doesNotThrow(() => {
            registration = api.registerDataProvider(createProvider({ id: 'p', displayName: 'First' }));
        });
        assert.strictEqual(remaining, 1);
        assert.ok(messages.includes('Timeline data provider listener failed: listener boom'));
        assert.doesNotThrow(() => { registration.dispose(); registration.dispose(); });
        assert.strictEqual(remaining, 2);
        assert.strictEqual(messages.filter((m) => m === 'Timeline data provider listener failed: listener boom').length, 2);
        const second = api.registerDataProvider(createProvider({ id: 'p', displayName: 'Second' }));
        registration.dispose();
        assert.deepStrictEqual(api.getDataProviders(), [{ id: 'p', displayName: 'Second' }]);
        second.dispose(); second.dispose();
        assert.deepStrictEqual(api.getDataProviders(), []);
    });
    test('retains trimmed metadata across mutation and unregister for in-flight calls', async () => {
        const harness = createHarness();
        const deferred = createDeferred<ContributedTimelineData>(); const started = createDeferred<void>();
        const provider = createProvider({
            id: ' orig ', displayName: ' Original ',
            provideData: (_resources, context) => {
                context.log('in-flight'); started.resolve(undefined); return deferred.promise;
            }
        });
        const registration = harness.api.registerDataProvider(provider);
        provider.id = 'mutated'; provider.displayName = 'Mutated';
        const pending = harness.api.showResources([uri('res')]);
        await started.promise; registration.dispose();
        assert.deepStrictEqual(harness.api.getDataProviders(), []);
        deferred.resolve({ items: [{ start: 0, end: 1 }] });
        const data = shownData(await pending);
        assert.ok(harness.messages.includes('[provider:orig] in-flight'));
        assert.deepStrictEqual(data.provider, { id: 'orig', displayName: 'Original' });
        assert.strictEqual(data.title, 'Original'); assert.strictEqual(data.id, 'provider:orig:res');
        assert.deepStrictEqual(harness.api.getData().provider, { id: 'orig', displayName: 'Original' });
    });
});
suite('Timeline API core showResources validation and options', () => {
    test('rejects malformed resources and empty arrays without canceling an active call', async () => {
        const harness = createHarness(); const deferredProvider = createDeferredProvider();
        harness.api.registerDataProvider(deferredProvider.provider);
        const pending = harness.api.showResources([uri('active')]);
        await deferredProvider.started;
        const source = harness.sources[0]; assert.ok(source);
        const throwingIndex: unknown[] = [];
        Object.defineProperty(throwingIndex, 0, {
            configurable: true, enumerable: true,
            get(): never { throw new Error('index boom'); }
        });
        const throwingToString = { toString(): string { throw new Error('resource boom'); } };
        const malformed: unknown[] = [
            'nope', null, undefined, 42, {}, true, ['string'], [42], [null], [undefined],
            [[]], [{ toString: undefined }], [{ toString: (): number => 42 }], [throwingToString], throwingIndex
        ];
        for (const input of malformed) {
            const result = await harness.api.showResources(input as unknown as readonly vscode.Uri[]);
            assert.deepStrictEqual(result, { status: 'error', message: 'Invalid resources passed to showResources.' });
            assert.strictEqual(source.cancelCalls, 0); assert.strictEqual(source.token.isCancellationRequested, false);
            assert.strictEqual(harness.sources.length, 1);
        }
        assert.deepStrictEqual(await harness.api.showResources([]), { status: 'unhandled' });
        assert.strictEqual(source.cancelCalls, 0); assert.strictEqual(source.token.isCancellationRequested, false);
        deferredProvider.deferred.resolve({ items: [{ start: 0, end: 1 }] });
        assert.strictEqual((await pending).status, 'shown'); assert.strictEqual(source.cancelCalls, 0);
    });
    test('probes resource toString once and reuses cached strings for defaults', async () => {
        for (const laterBehavior of ['different', 'throw']) {
            const harness = createHarness(); let calls = 0;
            const resource = {
                toString(): string {
                    calls += 1;
                    if (calls === 1) {
                        return 'first';
                    }
                    if (laterBehavior === 'throw') {
                        throw new Error('later boom');
                    }
                    return 'later';
                }
            } as unknown as vscode.Uri;
            harness.api.registerDataProvider(createProvider({
                provideData: (resources) => {
                    assert.strictEqual(resources.length, 1); assert.strictEqual(resources[0], resource);
                    return { items: [{ start: 0, end: 1 }] };
                }
            }));
            const data = shownData(await harness.api.showResources([resource]));
            assert.strictEqual(calls, 1); assert.strictEqual(data.id, 'provider:test.provider:first');
            assert.strictEqual(data.sourceUri, 'first');
        }
    });
    test('treats invalid options and non-string providerId as omitted and matches exact ids', async () => {
        const harness = createHarness(); let canHandleCalls = 0;
        harness.api.registerDataProvider(createProvider({
            id: 'p', displayName: 'P', canHandle: () => { canHandleCalls += 1; return true; }
        }));
        const throwingProviderId: Record<string, unknown> = { reveal: true };
        createThrowingGetter(throwingProviderId, 'providerId');
        const throwingReveal: Record<string, unknown> = { providerId: 'p' };
        createThrowingGetter(throwingReveal, 'reveal');
        const invalidOptions: unknown[] = [
            undefined, null, 42, 'text', [], throwingProviderId, throwingReveal,
            { providerId: 42 }, { providerId: null }, { providerId: {} }
        ];
        for (const option of invalidOptions) {
            const before = harness.getRevealCalls();
            const result = await harness.api.showResources([uri('res')], option as ShowResourcesOptions);
            assert.strictEqual(result.status, 'shown'); assert.strictEqual(harness.getRevealCalls(), before + 1);
        }
        assert.strictEqual(canHandleCalls, invalidOptions.length);
        const selected = await harness.api.showResources([uri('res')], { providerId: 'p' });
        assert.strictEqual(selected.status, 'shown'); assert.strictEqual(canHandleCalls, invalidOptions.length);
        assert.strictEqual(harness.getRevealCalls(), invalidOptions.length + 1);
        for (const providerId of ['P', ' p ', '']) {
            const result = await harness.api.showResources([uri('res')], { providerId });
            assert.deepStrictEqual(result, { status: 'error', message: `Unknown Timeline data provider "${providerId}"` });
        }
        assert.strictEqual(canHandleCalls, invalidOptions.length);
    });
    test('disables reveal only for exact false', async () => {
        const harness = createHarness(); harness.api.registerDataProvider(createProvider());
        const cases: Array<[unknown, boolean]> = [
            [undefined, true], [{}, true], [{ reveal: true }, true], [{ reveal: 1 }, true],
            [{ reveal: 0 }, true], [{ reveal: null }, true], [{ reveal: 'false' }, true], [{ reveal: false }, false]
        ];
        for (const [options, reveals] of cases) {
            const before = harness.getRevealCalls();
            const result = await harness.api.showResources([uri('res')], options as ShowResourcesOptions);
            assert.strictEqual(result.status, 'shown');
            assert.strictEqual(harness.getRevealCalls(), before + (reveals ? 1 : 0));
        }
    });
});
suite('Timeline API core showResources selection and invocation', () => {
    test('explicit providerId skips canHandle and does not fall back on failure', async () => {
        const harness = createHarness(); let p1CanHandle = 0; let p2Calls = 0;
        harness.api.registerDataProvider(createProvider({ id: 'p1',
            canHandle: () => { p1CanHandle += 1; return true; },
            provideData: () => { throw new Error('explicit boom'); } }));
        harness.api.registerDataProvider(createProvider({ id: 'p2',
            canHandle: () => { p2Calls += 1; return true; },
            provideData: () => { p2Calls += 1; return { items: [{ start: 0, end: 1 }] }; } }));
        const result = await harness.api.showResources([uri('res')], { providerId: 'p1' });
        assert.deepStrictEqual(result, { status: 'error', message: 'Timeline data provider "p1" failed: explicit boom' });
        assert.strictEqual(p1CanHandle, 0); assert.strictEqual(p2Calls, 0);
        assert.ok(harness.messages.includes('[provider:p1] provideData failed: explicit boom'));
        const unknown = await harness.api.showResources([uri('res')], { providerId: 'missing' });
        assert.deepStrictEqual(unknown, { status: 'error', message: 'Unknown Timeline data provider "missing"' });
    });
    test('scans in order with fresh resource copies, preserved this, and failure logging', async () => {
        const harness = createHarness(); const order: string[] = []; const thisChecks: boolean[] = [];
        const seenStrings: string[][] = []; const seenArrays: Array<readonly vscode.Uri[]> = [];
        let provideStrings: string[] = []; let provideArray: readonly vscode.Uri[] | undefined;
        const p1 = createProvider({ id: 'p1',
            canHandle: function (this: TimelineDataProvider, resources: readonly vscode.Uri[]): boolean {
                order.push('p1'); thisChecks.push(this === p1); seenStrings.push(resources.map((r) => r.toString())); seenArrays.push(resources); return false;
            } });
        const p2 = createProvider({ id: 'p2',
            canHandle: async function (this: TimelineDataProvider, resources: readonly vscode.Uri[]): Promise<boolean> {
                order.push('p2'); thisChecks.push(this === p2); seenStrings.push(resources.map((r) => r.toString())); seenArrays.push(resources);
                const mutable = resources as vscode.Uri[]; mutable.push(uri('extra')); mutable[0] = uri('mutated'); return false;
            } });
        const p3 = createProvider({ id: 'p3',
            canHandle: function (this: TimelineDataProvider, resources: readonly vscode.Uri[]): Promise<boolean> {
                order.push('p3'); thisChecks.push(this === p3); seenStrings.push(resources.map((r) => r.toString())); seenArrays.push(resources);
                return Promise.resolve(true);
            },
            provideData: (resources) => {
                provideStrings = resources.map((r) => r.toString()); provideArray = resources;
                (resources as vscode.Uri[]).push(uri('own')); return { items: [{ start: 0, end: 1 }] };
            } });
        let p4Calls = 0;
        harness.api.registerDataProvider(p1); harness.api.registerDataProvider(p2); harness.api.registerDataProvider(p3);
        harness.api.registerDataProvider(createProvider({ id: 'p4', canHandle: () => { p4Calls += 1; return true; } }));
        const sourceResources = [uri('r1'), uri('r2')];
        assert.strictEqual((await harness.api.showResources(sourceResources)).status, 'shown');
        assert.deepStrictEqual(order, ['p1', 'p2', 'p3']); assert.deepStrictEqual(thisChecks, [true, true, true]);
        assert.deepStrictEqual(seenStrings, [['r1', 'r2'], ['r1', 'r2'], ['r1', 'r2']]);
        assert.notStrictEqual(seenArrays[0], seenArrays[1]); assert.notStrictEqual(seenArrays[1], seenArrays[2]);
        assert.notStrictEqual(seenArrays[2], sourceResources); assert.deepStrictEqual(provideStrings, ['r1', 'r2']);
        assert.ok(provideArray); assert.notStrictEqual(provideArray, seenArrays[2]); assert.strictEqual(p4Calls, 0);
        const failures = createHarness();
        failures.api.registerDataProvider(createProvider({ id: 'thrower', canHandle: () => { throw new Error('sync fail'); } }));
        failures.api.registerDataProvider(createProvider({ id: 'rejecter', canHandle: () => Promise.reject(new Error('async fail')) }));
        failures.api.registerDataProvider(createProvider({ id: 'matcher' }));
        assert.strictEqual((await failures.api.showResources([uri('res')])).status, 'shown');
        assert.ok(failures.messages.includes('[provider:thrower] canHandle failed: sync fail'));
        assert.ok(failures.messages.includes('[provider:rejecter] canHandle failed: async fail'));
        const none = createHarness();
        none.api.registerDataProvider(createProvider({ id: 'none', canHandle: () => false }));
        assert.deepStrictEqual(await none.api.showResources([uri('res')]), { status: 'unhandled' });
        assert.strictEqual(none.getRevealCalls(), 0);
    });
    test('ignores providers registered after call start and keeps mid-canHandle candidates', async () => {
        const first = createHarness(); const started = createDeferred<void>(); const handled = createDeferred<boolean>();
        first.api.registerDataProvider(createProvider({
            id: 'first', canHandle: () => { started.resolve(undefined); return handled.promise; }
        }));
        const pending = first.api.showResources([uri('r')]);
        await started.promise;
        let secondCalls = 0;
        first.api.registerDataProvider(createProvider({
            id: 'second', canHandle: () => { secondCalls += 1; return true; },
            provideData: () => { secondCalls += 1; return { items: [{ start: 0, end: 1 }] }; }
        }));
        handled.resolve(false);
        assert.deepStrictEqual(await pending, { status: 'unhandled' }); assert.strictEqual(secondCalls, 0);
        const second = createHarness(); const startedMid = createDeferred<void>();
        const resolveMid = createDeferred<boolean>(); let provideCalls = 0;
        const registration = second.api.registerDataProvider(createProvider({
            id: 'mid', displayName: 'Mid',
            canHandle: () => { startedMid.resolve(undefined); return resolveMid.promise; },
            provideData: () => { provideCalls += 1; return { items: [{ start: 0, end: 1 }] }; }
        }));
        const pendingMid = second.api.showResources([uri('r')]);
        await startedMid.promise; registration.dispose();
        assert.deepStrictEqual(second.api.getDataProviders(), []);
        resolveMid.resolve(true);
        const midData = shownData(await pendingMid);
        assert.strictEqual(provideCalls, 1); assert.deepStrictEqual(midData.provider, { id: 'mid', displayName: 'Mid' });
    });
    test('isolates resources from caller and provider mutations and handles context.log', async () => {
        const harness = createHarness(); const seenCanHandle: string[][] = []; let provideStrings: string[] = [];
        harness.api.registerDataProvider(createProvider({
            canHandle: (resources) => { seenCanHandle.push(resources.map((r) => r.toString())); return true; },
            provideData: (resources) => {
                provideStrings = resources.map((r) => r.toString());
                (resources as vscode.Uri[]).pop(); (resources as vscode.Uri[]).push(uri('extra'));
                return { domain: { start: 5, end: 5 }, items: [{ start: 0, end: 1 }] };
            } }));
        const resources = [uri('r1'), uri('r2')];
        const pending = harness.api.showResources(resources);
        resources.pop(); resources.push(uri('changed'));
        const data = shownData(await pending);
        assert.deepStrictEqual(seenCanHandle, [['r1', 'r2']]); assert.deepStrictEqual(provideStrings, ['r1', 'r2']);
        assert.strictEqual(data.id, 'provider:test.provider:r1,r2');
        assert.strictEqual(data.sourceUri, undefined); assert.strictEqual(data.domain, undefined);
        const logHarness = createHarness();
        logHarness.api.registerDataProvider(createProvider({ provideData: (_resources, context) => {
            context.log('plain'); context.log(42 as unknown as string); context.log(true as unknown as string);
            context.log({ toString: (): string => 'custom' } as unknown as string);
            const unprintable = { toString(): string { throw new Error('coerce fail'); } };
            context.log(unprintable as unknown as string); return { items: [{ start: 0, end: 1 }] };
        } }));
        assert.strictEqual((await logHarness.api.showResources([uri('res')])).status, 'shown');
        assert.deepStrictEqual(logHarness.messages, [
            '[provider:test.provider] plain', '[provider:test.provider] 42', '[provider:test.provider] true',
            '[provider:test.provider] custom', '[provider:test.provider] [unprintable log message]'
        ]);
        const throwingLogger = (): void => { throw new Error('logger fail'); };
        const throwingHarness = createHarness({ log: throwingLogger });
        throwingHarness.api.registerDataProvider(createProvider({ provideData: (_resources, context) => {
            context.log('ignored'); return { items: [{ start: 0, end: 1 }] };
        } }));
        assert.strictEqual((await throwingHarness.api.showResources([uri('res')])).status, 'shown');
        assert.strictEqual(throwingHarness.api.getData().sourceKind, 'provider');
        const failHarness = createHarness({ log: throwingLogger });
        failHarness.api.registerDataProvider(createProvider({ provideData: () => { throw new Error('nope'); } }));
        assert.deepStrictEqual(await failHarness.api.showResources([uri('res')]), {
            status: 'error', message: 'Timeline data provider "test.provider" failed: nope' });
    });
});
suite('Timeline API core showResources normalization and errors', () => {
    test('normalizes single-resource defaults and ignores spoofed sourceKind and provider', async () => {
        const harness = createHarness();
        harness.api.registerDataProvider(createProvider({ id: ' test ', displayName: ' Test Provider ',
            provideData: () => ({ sourceKind: 'api', provider: { id: 'spoof', displayName: 'Spoof' },
                items: [{ start: 1, end: 2 }] } as unknown as ContributedTimelineData) }));
        const data = shownData(await harness.api.showResources([uri('file:///one.ts')]));
        assert.strictEqual(data.sourceKind, 'provider');
        assert.deepStrictEqual(data.provider, { id: 'test', displayName: 'Test Provider' });
        assert.strictEqual(data.title, 'Test Provider'); assert.strictEqual(data.id, 'provider:test:file:///one.ts');
        assert.strictEqual(data.sourceUri, 'file:///one.ts');
        assert.deepStrictEqual(data.items, [{
            id: 'provider:test:file:///one.ts:1', label: 'Item 1', lane: 'Events', start: 1, end: 2
        }]);
        assert.strictEqual(data.domain, undefined); assert.strictEqual(harness.api.getData().domain, undefined);
        assert.strictEqual(harness.controller.getData(), data);
    });
    test('preserves contributed metadata and item fields while dropping invalid items and deduping', async () => {
        const harness = createHarness();
        const firstItem = {
            id: 'dup', label: 'First', lane: 'Lane A', start: 5, end: 3,
            color: 'red', category: 'cat', sourceLine: 7, sourceUri: 'item.ts'
        };
        harness.api.registerDataProvider(createProvider({ provideData: () => ({
            id: ' custom-id ', title: ' Custom Title ', sourceUri: ' source.ts ', domain: { start: 0, end: 10 },
            items: [firstItem, { id: 'dup', label: 'Second', lane: 'Lane B', start: 1, end: 2 },
                null, [], { start: 'bad', end: 2 }, { start: 0, end: 1 }]
        } as unknown as ContributedTimelineData) }));
        const data = shownData(await harness.api.showResources([uri('a'), uri('b')]));
        assert.strictEqual(data.id, 'custom-id'); assert.strictEqual(data.title, 'Custom Title');
        assert.strictEqual(data.sourceUri, 'source.ts'); assert.deepStrictEqual(data.domain, { start: 0, end: 10 });
        assert.deepStrictEqual(data.provider, { id: 'test.provider', displayName: 'Test Provider' });
        assert.strictEqual(data.sourceKind, 'provider'); assert.strictEqual(data.items.length, 3);
        assert.deepStrictEqual(data.items[0], { ...firstItem, start: 3, end: 5 });
        assert.strictEqual(data.items[1].id, 'dup-2');
        assert.deepStrictEqual(data.items[2], { id: 'custom-id:3', label: 'Item 3', lane: 'Events', start: 0, end: 1 });
    });
    test('reports provideData throw and reject with exact logs and unchanged state', async () => {
        for (const mode of ['throw', 'reject']) {
            const controller = createController({ initialRange: { start: 1, end: 2 }, initialNotice: 'keep' });
            const harness = createHarness({ controller });
            harness.api.registerDataProvider(createProvider({
                provideData: () => {
                    if (mode === 'throw') {
                        throw new Error('boom');
                    }
                    return Promise.reject(new Error('boom'));
                }
            }));
            const result = await harness.api.showResources([uri('res')]);
            assert.deepStrictEqual(result, { status: 'error', message: 'Timeline data provider "test.provider" failed: boom' });
            assert.ok(harness.messages.includes('[provider:test.provider] provideData failed: boom'));
            assert.strictEqual(harness.api.getData(), controller.getData());
            assert.strictEqual(harness.api.getData().id, 'trace-1');
            assert.deepStrictEqual(harness.api.getSelection(), { start: 1, end: 2 });
            assert.strictEqual(controller.getNotice(), 'keep'); assert.strictEqual(harness.getRevealCalls(), 0);
        }
    });
    test('reports malformed and zero-item provider data with logs and unchanged state', async () => {
        const controller = createController({ initialRange: { start: 1, end: 2 }, initialNotice: 'keep' });
        const harness = createHarness({ controller });
        const throwingItems: Record<string, unknown> = {}; createThrowingGetter(throwingItems, 'items');
        const throwingTitle: Record<string, unknown> = { items: [{ start: 0, end: 1 }] };
        createThrowingGetter(throwingTitle, 'title');
        const badItem: Record<string, unknown> = { end: 1 }; createThrowingGetter(badItem, 'start');
        const invalid = 'Provider "test.provider" returned invalid timeline data.';
        const noItems = 'Provider "test.provider" returned no valid timeline items.';
        const cases: Array<[unknown, string]> = [
            [null, invalid], [[], invalid], ['text', invalid], [42, invalid], [{}, invalid],
            [throwingItems, invalid], [throwingTitle, invalid], [{ items: 'nope' }, invalid],
            [{ items: [badItem] }, invalid], [{ items: [] }, noItems],
            [{ items: [null, [], { start: 'x', end: 2 }] }, noItems]
        ];
        let current: unknown = null;
        harness.api.registerDataProvider(createProvider({ provideData: () => current as ContributedTimelineData }));
        for (const [contributed, message] of cases) {
            current = contributed;
            const result = await harness.api.showResources([uri('res')]);
            assert.deepStrictEqual(result, { status: 'error', message });
            assert.ok(harness.messages.includes(`[provider:test.provider] ${message}`));
            assert.strictEqual(harness.api.getData().id, 'trace-1');
            assert.deepStrictEqual(harness.api.getSelection(), { start: 1, end: 2 });
            assert.strictEqual(controller.getNotice(), 'keep');
        }
        assert.strictEqual(harness.getRevealCalls(), 0);
    });
    test('handles unexpected exceptions, preserves state, and never rejects', async () => {
        const sourceHarness = createHarness({ createCancellationSource: () => { throw new Error('source boom'); } });
        sourceHarness.api.registerDataProvider(createProvider());
        assert.deepStrictEqual(await sourceHarness.api.showResources([uri('res')]), { status: 'error', message: 'source boom' });
        assert.ok(sourceHarness.messages.includes('Timeline showResources failed: source boom'));
        const controller = new ThrowingSetDataController({
            initialData: createData(), initialRange: { start: 1, end: 2 }, initialNotice: 'keep'
        });
        const harness = createHarness({ controller }); harness.api.registerDataProvider(createProvider());
        assert.deepStrictEqual(await harness.api.showResources([uri('res')]), { status: 'error', message: 'apply boom' });
        assert.ok(harness.messages.includes('[provider:test.provider] apply boom'));
        assert.ok(!harness.messages.some((m) => m.startsWith('Timeline showResources failed:')));
        assert.strictEqual(harness.api.getData().id, 'trace-1');
        assert.deepStrictEqual(harness.api.getSelection(), { start: 1, end: 2 });
        assert.strictEqual(controller.getNotice(), 'keep'); assert.strictEqual(harness.getRevealCalls(), 0);
        const noReject = createHarness();
        noReject.api.registerDataProvider(createProvider({
            id: 'throwing', canHandle: () => { throw new Error('canHandle boom'); },
            provideData: () => { throw new Error('provide boom'); }
        }));
        noReject.api.registerDataProvider(createProvider({
            id: 'malformed', canHandle: () => false, provideData: () => ({ items: [] })
        }));
        await assert.doesNotReject(async () => {
            await noReject.api.showResources([uri('res')], { providerId: 'throwing' });
            await noReject.api.showResources([uri('res')], { providerId: 'malformed' });
            await noReject.api.showResources([uri('res')], { providerId: 'missing' });
            await noReject.api.showResources([null as unknown as vscode.Uri]);
        });
    });
});
suite('Timeline API core showResources success and reveal', () => {
    test('applies provider data, resets active selection, and awaits default reveal', async () => {
        const controller = createController({ initialRange: { start: 1, end: 2 } });
        const revealStarted = createDeferred<void>(); const revealGate = createDeferred<void>();
        const harness = createHarness({
            controller,
            reveal: () => { revealStarted.resolve(undefined); return revealGate.promise; }
        });
        const dataEvents: TimelineData[] = [];
        const selectionEvents: Array<{ source: string; windowChanged: boolean; range: TimeRange | null; dataId: string }> = [];
        harness.api.onDidChangeData((data) => { dataEvents.push(data); });
        harness.api.onDidChangeSelection((event) => {
            selectionEvents.push({ source: event.source, windowChanged: event.windowChanged, range: event.range, dataId: event.dataId });
        });
        harness.api.registerDataProvider(createProvider());
        let resolved = false;
        const pending = harness.api.showResources([uri('res')]).then((result) => { resolved = true; return result; });
        await revealStarted.promise;
        assert.strictEqual(resolved, false); assert.strictEqual(harness.getRevealCalls(), 1);
        assert.strictEqual(harness.api.getData().id, 'provider:test.provider:res');
        assert.strictEqual(harness.controller.getData().sourceKind, 'provider');
        revealGate.resolve(undefined);
        const data = shownData(await pending);
        assert.strictEqual(resolved, true); assert.strictEqual(dataEvents.length, 1);
        assert.strictEqual(dataEvents[0], harness.controller.getData());
        assert.deepStrictEqual(selectionEvents, [{
            source: 'provider', windowChanged: true, range: null, dataId: 'provider:test.provider:res'
        }]);
        assert.strictEqual(harness.api.getSelection(), null); assert.strictEqual(harness.controller.getNotice(), null);
        assert.strictEqual(data, harness.controller.getData());
    });
    test('logs reveal failures but still returns shown with data applied', async () => {
        const harness = createHarness({ reveal: () => Promise.reject(new Error('reveal boom')) });
        harness.api.registerDataProvider(createProvider());
        const data = shownData(await harness.api.showResources([uri('res')]));
        assert.ok(harness.messages.includes('[provider:test.provider] reveal failed: reveal boom'));
        assert.strictEqual(data.id, 'provider:test.provider:res'); assert.strictEqual(data.sourceKind, 'provider');
        assert.strictEqual(harness.getRevealCalls(), 1);
    });
});
