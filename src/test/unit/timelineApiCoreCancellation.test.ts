import * as assert from 'assert';
import type * as vscode from 'vscode';
import type { ContributedTimelineData, ShowResourcesResult, TimelineDataProvider } from '../../services/apiTypes.js';
import type { CancellationSource } from '../../services/timelineApiCore.js';
import { createTimelineApiCore } from '../../services/timelineApiCore.js';
import type { TimelineData, TimelineItem } from '../../shared/timelineTypes.js';
import type { TimelineControllerOptions } from '../../timeline/timelineController.js';
import { TimelineController } from '../../timeline/timelineController.js';

interface FakeSource extends CancellationSource { cancelCalls: number; disposeCalls: number; postDisposeTokenReads: number; }
interface Deferred<T> { promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void; }
type Stage = 'canHandle' | 'provideData';
interface HarnessOptions { controller?: TimelineController; reveal?: () => Thenable<void>; }

function createCancellationFactory(): { sources: FakeSource[]; create: () => CancellationSource } {
    const sources: FakeSource[] = [];
    const create = (): CancellationSource => {
        const fakeToken = {} as { readonly isCancellationRequested: boolean };
        let canceled = false;
        let disposed = false;
        const source: FakeSource = {
            token: fakeToken as unknown as vscode.CancellationToken,
            cancelCalls: 0,
            disposeCalls: 0,
            postDisposeTokenReads: 0,
            cancel(): void {
                source.cancelCalls += 1;
                canceled = true;
            },
            dispose(): void {
                source.disposeCalls += 1;
                disposed = true;
            }
        };
        Object.defineProperty(fakeToken, 'isCancellationRequested', {
            enumerable: true,
            get(): boolean {
                if (disposed) {
                    source.postDisposeTokenReads += 1;
                    throw new Error('cancellationToken read after dispose');
                }
                return canceled;
            }
        });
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

function createItem(id: string, start: number, end: number): TimelineItem {
    return { id, label: id, lane: 'Lane A', start, end };
}

function createData(overrides: Partial<TimelineData> = {}): TimelineData {
    return { id: 'trace-1', title: 'Trace One', sourceKind: 'selection', domain: { start: 0, end: 10 },
        items: [createItem('a', 1, 2), createItem('b', 3, 4), createItem('c', 5, 6)], ...overrides };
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
        createCancellationSource: factory.create,
        reveal: () => {
            revealCalls += 1;
            return options.reveal === undefined ? Promise.resolve() : options.reveal();
        },
        log: (message: string): void => { messages.push(message); }
    });
    return { api: handle.api, handle, controller, sources: factory.sources, messages,
        getRevealCalls: (): number => revealCalls };
}

function uri(value: string): vscode.Uri {
    return { toString: (): string => value } as unknown as vscode.Uri;
}

function createProvider(overrides: Partial<TimelineDataProvider> = {}): TimelineDataProvider {
    return { id: 'test.provider', displayName: 'Test Provider', canHandle: () => true,
        provideData: () => ({ items: [{ start: 0, end: 1 }] }), ...overrides };
}

function createProvideDataProvider(id: string, overrides: Partial<TimelineDataProvider> = {}) {
    const deferred = createDeferred<ContributedTimelineData>();
    const started = createDeferred<void>();
    const tokens: vscode.CancellationToken[] = [];
    let provideDataCalls = 0;
    const provider = createProvider({
        ...overrides,
        id,
        displayName: overrides.displayName ?? id,
        provideData: (_resources, context) => {
            provideDataCalls += 1;
            tokens.push(context.cancellationToken);
            started.resolve(undefined);
            return deferred.promise;
        }
    });
    return { provider, deferred, started: started.promise, tokens, getCalls: (): number => provideDataCalls };
}

function createCanHandleProvider(id: string, overrides: Partial<TimelineDataProvider> = {}) {
    const deferred = createDeferred<boolean>();
    const started = createDeferred<void>();
    let canHandleCalls = 0;
    let provideDataCalls = 0;
    const provider = createProvider({
        ...overrides,
        id,
        displayName: overrides.displayName ?? id,
        canHandle: () => {
            canHandleCalls += 1;
            started.resolve(undefined);
            return deferred.promise;
        },
        provideData: () => {
            provideDataCalls += 1;
            return { items: [{ start: 0, end: 1 }] };
        }
    });
    return { provider, deferred, started: started.promise,
        getCanHandleCalls: (): number => canHandleCalls, getProvideDataCalls: (): number => provideDataCalls };
}

function createStageGate(stage: Stage, id = 'hung') {
    if (stage === 'canHandle') {
        const hung = createCanHandleProvider(id);
        return { provider: hung.provider, started: hung.started,
            resolve: (): void => { hung.deferred.resolve(true); },
            reject: (error: unknown): void => { hung.deferred.reject(error); },
            getProvideDataCalls: hung.getProvideDataCalls };
    }
    const hung = createProvideDataProvider(id);
    return { provider: hung.provider, started: hung.started,
        resolve: (): void => { hung.deferred.resolve({ id: 'late-data', items: [{ start: 0, end: 1 }] }); },
        reject: (error: unknown): void => { hung.deferred.reject(error); },
        getProvideDataCalls: hung.getCalls };
}

function shownData(result: ShowResourcesResult): TimelineData {
    assert.strictEqual(result.status, 'shown');
    if (result.status !== 'shown') {
        throw new Error('expected shown result');
    }
    return result.data;
}

suite('Timeline API core showResources superseding', () => {
    test('a second showResources cancels the first and late resolution does not overwrite', async () => {
        const harness = createHarness();
        const slow = createProvideDataProvider('slow');
        harness.api.registerDataProvider(slow.provider);
        harness.api.registerDataProvider(createProvider({
            id: 'fast',
            provideData: () => ({ id: 'fast-data', items: [{ start: 0, end: 1 }] })
        }));
        const first = harness.api.showResources([uri('first')], { providerId: 'slow' });
        await slow.started;
        const firstSource = harness.sources[0];
        assert.ok(firstSource);
        assert.strictEqual(firstSource.cancelCalls, 0);
        assert.strictEqual(slow.tokens[0].isCancellationRequested, false);
        const secondResult = await harness.api.showResources([uri('second')], { providerId: 'fast' });
        assert.strictEqual(shownData(secondResult).id, 'fast-data');
        assert.ok(firstSource.cancelCalls >= 1);
        assert.strictEqual(firstSource.token.isCancellationRequested, true);
        assert.strictEqual(slow.tokens[0].isCancellationRequested, true);
        assert.strictEqual(harness.api.getData().id, 'fast-data');
        slow.deferred.resolve({ id: 'late-data', items: [{ start: 0, end: 1 }] });
        assert.deepStrictEqual(await first, { status: 'cancelled' });
        assert.strictEqual(harness.api.getData().id, 'fast-data');
        assert.strictEqual(harness.controller.getData().sourceKind, 'provider');
        assert.deepStrictEqual(harness.messages, []);
    });

    test('late provider rejection after superseding is ignored without logging', async () => {
        const harness = createHarness();
        const slow = createProvideDataProvider('slow');
        harness.api.registerDataProvider(slow.provider);
        harness.api.registerDataProvider(createProvider({
            id: 'fast',
            provideData: () => ({ id: 'fast-data', items: [{ start: 0, end: 1 }] })
        }));
        const first = harness.api.showResources([uri('first')], { providerId: 'slow' });
        await slow.started;
        assert.strictEqual(
            (await harness.api.showResources([uri('second')], { providerId: 'fast' })).status,
            'shown'
        );
        slow.deferred.reject(new Error('late failure'));
        assert.deepStrictEqual(await first, { status: 'cancelled' });
        assert.strictEqual(harness.api.getData().id, 'fast-data');
        assert.ok(!harness.messages.some((message) => message.includes('provideData failed')));
        assert.deepStrictEqual(harness.messages, []);
    });

    test('late malformed result after superseding returns cancelled without logging', async () => {
        const harness = createHarness();
        const slow = createProvideDataProvider('slow');
        harness.api.registerDataProvider(slow.provider);
        harness.api.registerDataProvider(createProvider({
            id: 'fast',
            provideData: () => ({ id: 'fast-data', items: [{ start: 0, end: 1 }] })
        }));
        const first = harness.api.showResources([uri('first')], { providerId: 'slow' });
        await slow.started;
        assert.strictEqual(
            (await harness.api.showResources([uri('second')], { providerId: 'fast' })).status,
            'shown'
        );
        slow.deferred.resolve({ items: [] });
        assert.deepStrictEqual(await first, { status: 'cancelled' });
        assert.strictEqual(harness.api.getData().id, 'fast-data');
        assert.deepStrictEqual(harness.messages, []);
    });

    test('superseding while awaiting canHandle stops before provideData and more providers', async () => {
        const harness = createHarness();
        const scan = createCanHandleProvider('scan');
        let fallbackCanHandleCalls = 0;
        harness.api.registerDataProvider(scan.provider);
        harness.api.registerDataProvider(createProvider({
            id: 'fallback',
            canHandle: () => {
                fallbackCanHandleCalls += 1;
                return true;
            }
        }));
        harness.api.registerDataProvider(createProvider({
            id: 'explicit',
            provideData: () => ({ id: 'explicit-data', items: [{ start: 0, end: 1 }] })
        }));
        const first = harness.api.showResources([uri('res')]);
        await scan.started;
        const source = harness.sources[0];
        assert.ok(source);
        assert.strictEqual(source.cancelCalls, 0);
        assert.strictEqual(
            (await harness.api.showResources([uri('res')], { providerId: 'explicit' })).status,
            'shown'
        );
        assert.ok(source.cancelCalls >= 1);
        assert.strictEqual(source.token.isCancellationRequested, true);
        scan.deferred.resolve(true);
        assert.deepStrictEqual(await first, { status: 'cancelled' });
        assert.strictEqual(scan.getCanHandleCalls(), 1);
        assert.strictEqual(scan.getProvideDataCalls(), 0);
        assert.strictEqual(fallbackCanHandleCalls, 0);
        assert.strictEqual(harness.api.getData().id, 'explicit-data');
        assert.deepStrictEqual(harness.messages, []);
    });
});

suite('Timeline API core showResources data replacement', () => {
    test('api.setData supersedes an in-flight call and retains api data', async () => {
        const harness = createHarness();
        const slow = createProvideDataProvider('slow');
        harness.api.registerDataProvider(slow.provider);
        const pending = harness.api.showResources([uri('res')], { providerId: 'slow' });
        await slow.started;
        const source = harness.sources[0];
        assert.ok(source);
        harness.api.setData(createData({ id: 'api-data' }));
        assert.ok(source.cancelCalls >= 1);
        assert.strictEqual(source.token.isCancellationRequested, true);
        slow.deferred.resolve({ id: 'late-data', items: [{ start: 0, end: 1 }] });
        assert.deepStrictEqual(await pending, { status: 'cancelled' });
        assert.strictEqual(harness.api.getData().id, 'api-data');
        assert.strictEqual(harness.api.getData().sourceKind, 'api');
        assert.deepStrictEqual(harness.messages, []);
    });

    test('host and editor controller data changes supersede in-flight calls', async () => {
        for (const origin of ['host', 'editor'] as const) {
            const harness = createHarness();
            const slow = createProvideDataProvider('slow');
            harness.api.registerDataProvider(slow.provider);
            const pending = harness.api.showResources([uri('res')], { providerId: 'slow' });
            await slow.started;
            const source = harness.sources[0];
            assert.ok(source);
            harness.controller.setData(createData({ id: `${origin}-data` }), { origin });
            assert.ok(source.cancelCalls >= 1);
            assert.strictEqual(source.token.isCancellationRequested, true);
            slow.deferred.resolve({ id: 'late-data', items: [{ start: 0, end: 1 }] });
            assert.deepStrictEqual(await pending, { status: 'cancelled' });
            assert.strictEqual(harness.api.getData().id, `${origin}-data`);
            assert.deepStrictEqual(harness.messages, []);
        }
    });

    test('setSelection and clearSelection do not cancel an in-flight call', async () => {
        const harness = createHarness();
        const slow = createProvideDataProvider('slow');
        harness.api.registerDataProvider(slow.provider);
        const pending = harness.api.showResources([uri('res')], { providerId: 'slow' });
        await slow.started;
        const source = harness.sources[0];
        assert.ok(source);
        assert.strictEqual(harness.api.setSelection({ start: 1, end: 2 }), true);
        harness.api.clearSelection();
        assert.strictEqual(source.cancelCalls, 0);
        assert.strictEqual(source.token.isCancellationRequested, false);
        slow.deferred.resolve({ id: 'provider-data', items: [{ start: 0, end: 1 }] });
        const data = shownData(await pending);
        assert.strictEqual(data.id, 'provider-data');
        assert.strictEqual(harness.api.getData().sourceKind, 'provider');
        assert.strictEqual(harness.api.getData().id, 'provider-data');
    });

    test('a call own provider-origin apply is not canceled', async () => {
        const harness = createHarness();
        const cancelCallsDuringApply: number[] = [];
        harness.api.onDidChangeData(() => {
            const source = harness.sources[0];
            cancelCallsDuringApply.push(source === undefined ? -1 : source.cancelCalls);
        });
        harness.api.registerDataProvider(createProvider({
            id: 'own',
            provideData: () => ({ id: 'own-data', items: [{ start: 0, end: 1 }] })
        }));
        const data = shownData(await harness.api.showResources([uri('res')], { providerId: 'own' }));
        assert.strictEqual(data.id, 'own-data');
        assert.deepStrictEqual(cancelCallsDuringApply, [0]);
        const source = harness.sources[0];
        assert.ok(source);
        assert.strictEqual(source.cancelCalls, 0);
        assert.strictEqual(harness.api.getData().id, 'own-data');
        assert.strictEqual(harness.api.getData().sourceKind, 'provider');
    });
});

suite('Timeline API core showResources hung providers', () => {
    test('hung provideData does not block a newer call and disposes once after settling', async () => {
        const harness = createHarness();
        const hung = createProvideDataProvider('hung');
        harness.api.registerDataProvider(hung.provider);
        harness.api.registerDataProvider(createProvider({
            id: 'fast',
            provideData: () => ({ id: 'fast-data', items: [{ start: 0, end: 1 }] })
        }));
        const first = harness.api.showResources([uri('first')], { providerId: 'hung' });
        await hung.started;
        const hungSource = harness.sources[0];
        assert.ok(hungSource);
        assert.strictEqual(
            (await harness.api.showResources([uri('second')], { providerId: 'fast' })).status,
            'shown'
        );
        assert.ok(hungSource.cancelCalls >= 1);
        assert.strictEqual(hungSource.token.isCancellationRequested, true);
        assert.strictEqual(hungSource.disposeCalls, 0);
        hung.deferred.resolve({ id: 'late-data', items: [{ start: 0, end: 1 }] });
        assert.deepStrictEqual(await first, { status: 'cancelled' });
        assert.strictEqual(hungSource.disposeCalls, 1);
        assert.strictEqual(harness.api.getData().id, 'fast-data');
    });

    test('hung canHandle does not block a newer call and disposes once after settling', async () => {
        const harness = createHarness();
        const hung = createCanHandleProvider('hung');
        harness.api.registerDataProvider(hung.provider);
        harness.api.registerDataProvider(createProvider({
            id: 'fast',
            provideData: () => ({ id: 'fast-data', items: [{ start: 0, end: 1 }] })
        }));
        const first = harness.api.showResources([uri('first')]);
        await hung.started;
        const hungSource = harness.sources[0];
        assert.ok(hungSource);
        assert.strictEqual(
            (await harness.api.showResources([uri('second')], { providerId: 'fast' })).status,
            'shown'
        );
        assert.ok(hungSource.cancelCalls >= 1);
        assert.strictEqual(hungSource.token.isCancellationRequested, true);
        assert.strictEqual(hungSource.disposeCalls, 0);
        hung.deferred.resolve(true);
        assert.deepStrictEqual(await first, { status: 'cancelled' });
        assert.strictEqual(hungSource.disposeCalls, 1);
        assert.strictEqual(hung.getProvideDataCalls(), 0);
        assert.strictEqual(harness.api.getData().id, 'fast-data');
    });
});

suite('Timeline API core showResources disposal', () => {
    test('disposal cancels and disposes an in-flight call without reading the token afterwards', async () => {
        for (const stage of ['canHandle', 'provideData'] as const) {
            const harness = createHarness();
            const gate = createStageGate(stage);
            harness.api.registerDataProvider(gate.provider);
            const original = harness.api.getData();
            const pending = harness.api.showResources([uri('res')]);
            await gate.started;
            const source = harness.sources[0];
            assert.ok(source);
            assert.strictEqual(source.cancelCalls, 0);
            assert.strictEqual(source.disposeCalls, 0);
            harness.handle.dispose();
            const cancelCallsAfterDispose = source.cancelCalls;
            assert.ok(cancelCallsAfterDispose >= 1);
            assert.strictEqual(source.disposeCalls, 1);
            harness.handle.dispose();
            assert.strictEqual(source.cancelCalls, cancelCallsAfterDispose);
            assert.strictEqual(source.disposeCalls, 1);
            gate.resolve();
            assert.deepStrictEqual(await pending, { status: 'cancelled' });
            assert.strictEqual(source.disposeCalls, 1);
            assert.strictEqual(source.postDisposeTokenReads, 0);
            assert.strictEqual(harness.api.getData(), original);
            assert.deepStrictEqual(harness.messages, []);
        }
    });

    test('late resolve and reject after API disposal are ignored without logging', async () => {
        for (const stage of ['canHandle', 'provideData'] as const) {
            for (const outcome of ['resolve', 'reject'] as const) {
                const harness = createHarness();
                const gate = createStageGate(stage);
                harness.api.registerDataProvider(gate.provider);
                const pending = harness.api.showResources([uri('res')]);
                await gate.started;
                const source = harness.sources[0];
                assert.ok(source);
                harness.handle.dispose();
                if (outcome === 'resolve') {
                    gate.resolve();
                } else {
                    gate.reject(new Error('late boom'));
                }
                assert.deepStrictEqual(await pending, { status: 'cancelled' });
                assert.strictEqual(source.disposeCalls, 1);
                assert.strictEqual(source.postDisposeTokenReads, 0);
                assert.deepStrictEqual(harness.messages, []);
            }
        }
    });
});

suite('Timeline API core showResources reveal', () => {
    test('a new call during reveal supersedes only not-yet-applied calls', async () => {
        const revealGate = createDeferred<void>();
        const revealStarted = createDeferred<void>();
        let revealCalls = 0;
        const harness = createHarness({
            reveal: () => {
                revealCalls += 1;
                if (revealCalls === 1) {
                    revealStarted.resolve(undefined);
                    return revealGate.promise;
                }
                return Promise.resolve();
            }
        });
        const slow = createProvideDataProvider('slow');
        harness.api.registerDataProvider(slow.provider);
        harness.api.registerDataProvider(createProvider({
            id: 'first',
            provideData: () => ({ id: 'first-data', items: [{ start: 0, end: 1 }] })
        }));
        harness.api.registerDataProvider(createProvider({
            id: 'second',
            provideData: () => ({ id: 'second-data', items: [{ start: 0, end: 1 }] })
        }));
        const first = harness.api.showResources([uri('first')], { providerId: 'first' });
        await revealStarted.promise;
        const firstSource = harness.sources[0];
        assert.ok(firstSource);
        assert.strictEqual(harness.api.getData().id, 'first-data');
        assert.strictEqual(revealCalls, 1);
        const notApplied = harness.api.showResources([uri('slow')], { providerId: 'slow' });
        await slow.started;
        const notAppliedSource = harness.sources[1];
        assert.ok(notAppliedSource);
        assert.strictEqual(firstSource.cancelCalls, 0);
        assert.strictEqual(firstSource.disposeCalls, 0);
        const second = await harness.api.showResources([uri('second')], { providerId: 'second' });
        assert.strictEqual(shownData(second).id, 'second-data');
        assert.strictEqual(harness.api.getData().id, 'second-data');
        assert.ok(notAppliedSource.cancelCalls >= 1);
        assert.strictEqual(notAppliedSource.token.isCancellationRequested, true);
        assert.strictEqual(firstSource.cancelCalls, 0);
        revealGate.resolve(undefined);
        const firstData = shownData(await first);
        assert.strictEqual(firstData.id, 'first-data');
        assert.strictEqual(revealCalls, 2);
        assert.strictEqual(harness.api.getData().id, 'second-data');
        slow.deferred.resolve({ id: 'late-data', items: [{ start: 0, end: 1 }] });
        assert.deepStrictEqual(await notApplied, { status: 'cancelled' });
        assert.strictEqual(harness.api.getData().id, 'second-data');
        assert.strictEqual(firstSource.disposeCalls, 1);
    });

    test('API disposal during reveal still returns shown and completes reveal', async () => {
        const revealGate = createDeferred<void>();
        const revealStarted = createDeferred<void>();
        let revealCalls = 0;
        const harness = createHarness({
            reveal: () => {
                revealCalls += 1;
                revealStarted.resolve(undefined);
                return revealGate.promise;
            }
        });
        harness.api.registerDataProvider(createProvider({
            id: 'first',
            provideData: () => ({ id: 'first-data', items: [{ start: 0, end: 1 }] })
        }));
        const pending = harness.api.showResources([uri('first')], { providerId: 'first' });
        await revealStarted.promise;
        const source = harness.sources[0];
        assert.ok(source);
        assert.strictEqual(source.cancelCalls, 0);
        assert.strictEqual(source.disposeCalls, 0);
        harness.handle.dispose();
        harness.handle.dispose();
        assert.strictEqual(source.cancelCalls, 0);
        assert.strictEqual(source.disposeCalls, 0);
        assert.strictEqual(harness.api.getData().id, 'first-data');
        revealGate.resolve(undefined);
        const data = shownData(await pending);
        assert.strictEqual(data.id, 'first-data');
        assert.strictEqual(revealCalls, 1);
        assert.strictEqual(source.disposeCalls, 1);
        assert.strictEqual(source.cancelCalls, 0);
        assert.strictEqual(harness.api.getData().id, 'first-data');
    });
});

suite('Timeline API core showResources source disposal', () => {
    test('disposes each call source exactly once on success, error, cancel, and disposal', async () => {
        const success = createHarness();
        success.api.registerDataProvider(createProvider({ id: 'ok' }));
        await success.api.showResources([uri('res')], { providerId: 'ok' });
        assert.strictEqual(success.sources[0].disposeCalls, 1);

        const failure = createHarness();
        failure.api.registerDataProvider(createProvider({
            id: 'bad',
            provideData: () => {
                throw new Error('boom');
            }
        }));
        await failure.api.showResources([uri('res')], { providerId: 'bad' });
        assert.strictEqual(failure.sources[0].disposeCalls, 1);

        const cancelled = createHarness();
        const slow = createProvideDataProvider('slow');
        cancelled.api.registerDataProvider(slow.provider);
        cancelled.api.registerDataProvider(createProvider({ id: 'fast' }));
        const pending = cancelled.api.showResources([uri('res')], { providerId: 'slow' });
        await slow.started;
        await cancelled.api.showResources([uri('res')], { providerId: 'fast' });
        slow.deferred.resolve({ id: 'late-data', items: [{ start: 0, end: 1 }] });
        assert.deepStrictEqual(await pending, { status: 'cancelled' });
        assert.strictEqual(cancelled.sources[0].disposeCalls, 1);
        assert.strictEqual(cancelled.sources[1].disposeCalls, 1);

        const disposed = createHarness();
        const gate = createStageGate('provideData');
        disposed.api.registerDataProvider(gate.provider);
        const disposedPending = disposed.api.showResources([uri('res')]);
        await gate.started;
        disposed.handle.dispose();
        gate.resolve();
        assert.deepStrictEqual(await disposedPending, { status: 'cancelled' });
        assert.strictEqual(disposed.sources[0].disposeCalls, 1);
    });
});
