import * as assert from 'assert';
import type * as vscode from 'vscode';
import { DataProviderRegistry } from '../../services/dataProviderRegistry.js';
import type { ProviderLog } from '../../services/dataProviderRegistry.js';
import type { TimelineDataProvider } from '../../services/apiTypes.js';
import type { TimelineDataProviderInfo } from '../../shared/timelineTypes.js';

function uri(value: string, counter?: { count: number }): vscode.Uri {
    return {
        toString(): string {
            if (counter) {
                counter.count += 1;
            }
            return value;
        }
    } as unknown as vscode.Uri;
}

function createLog(): { messages: string[]; log: ProviderLog } {
    const messages: string[] = [];
    return { messages, log: (message: string) => { messages.push(message); } };
}

function createDeferred<T>(): { promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void } {
    let resolveFn: (value: T) => void = () => undefined;
    let rejectFn: (error: unknown) => void = () => undefined;
    const promise = new Promise<T>((resolve, reject) => {
        resolveFn = resolve;
        rejectFn = reject;
    });
    return { promise, resolve: resolveFn, reject: rejectFn };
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

function provider(fields?: Record<string, unknown>): TimelineDataProvider {
    return {
        id: 'test.provider',
        displayName: 'Test Provider',
        canHandle: () => true,
        provideData: () => ({ items: [{ start: 0, end: 1 }] }),
        ...(fields ?? {})
    } as unknown as TimelineDataProvider;
}

function throwingGetter(target: object, property: string): void {
    Object.defineProperty(target, property, { configurable: true, get() { throw new Error(`${property} failed`); } });
}

function throwingProvider(property: string): TimelineDataProvider {
    const value: Record<string, unknown> = { id: 'test.provider', displayName: 'Test Provider', canHandle: () => true, provideData: () => ({ items: [{ start: 0, end: 1 }] }) };
    throwingGetter(value, property);
    return value as unknown as TimelineDataProvider;
}

function registered(fields?: Record<string, unknown>, log?: ProviderLog) {
    const registry = new DataProviderRegistry({ log });
    const p = provider(fields);
    return { registry, provider: p, disposer: registry.register(p) };
}

suite('DataProviderRegistry registration', () => {
    test('registers in order, trims snapshots, and returns fresh lists', () => {
        const registry = new DataProviderRegistry();
        const first = provider({ id: ' first ', displayName: ' First ' });
        registry.register(first);
        registry.register(provider({ id: 'second', displayName: 'Second' }));
        const expected = [{ id: 'first', displayName: 'First' }, { id: 'second', displayName: 'Second' }];
        assert.deepStrictEqual(registry.list(), expected);
        assert.strictEqual(registry.get('first'), first);
        assert.strictEqual(registry.get(' first '), undefined);
        assert.strictEqual(registry.get('Second'), undefined);
        const listOne = registry.list();
        const listTwo = registry.list();
        assert.notStrictEqual(listOne, listTwo);
        assert.notStrictEqual(listOne[0], listTwo[0]);
        listOne[0].displayName = 'Mutated';
        assert.deepStrictEqual(registry.list(), expected);
    });

    test('notifies synchronously with fresh snapshots and idempotent disposables', () => {
        const registry = new DataProviderRegistry();
        const firstCalls: Array<readonly TimelineDataProviderInfo[]> = [];
        const secondCalls: Array<readonly TimelineDataProviderInfo[]> = [];
        let events = 0;
        const firstListener = registry.onDidChange((providers) => {
            events += 1;
            firstCalls.push(providers);
            if (providers.length > 0) {
                providers[0].displayName = 'Changed';
            }
        });
        const secondListener = registry.onDidChange((providers) => { secondCalls.push(providers); });
        const disposer = registry.register(provider({ id: ' p ', displayName: ' P ' }));
        assert.strictEqual(events, 1);
        assert.deepStrictEqual(secondCalls[0], [{ id: 'p', displayName: 'P' }]);
        assert.deepStrictEqual(registry.list(), [{ id: 'p', displayName: 'P' }]);
        assert.notStrictEqual(firstCalls[0], secondCalls[0]);
        assert.notStrictEqual(firstCalls[0][0], secondCalls[0][0]);
        disposer.dispose();
        assert.strictEqual(events, 2);
        assert.deepStrictEqual(secondCalls[1], []);
        disposer.dispose();
        assert.strictEqual(events, 2);
        secondListener.dispose();
        secondListener.dispose();
        registry.register(provider({ id: 'q', displayName: 'Q' }));
        assert.strictEqual(events, 3);
        assert.strictEqual(secondCalls.length, 2);
        firstListener.dispose();
    });

    test('isolates listener errors, logs them, and survives a throwing logger', () => {
        const capture = createLog();
        const registry = new DataProviderRegistry({ log: capture.log });
        const calls: string[] = [];
        registry.onDidChange(() => { calls.push('error'); throw new Error('listener boom'); });
        registry.onDidChange(() => { calls.push('string'); throw 'raw failure'; });
        registry.onDidChange(() => { calls.push('ok'); });
        registry.register(provider({ id: 'a' }));
        assert.deepStrictEqual(calls, ['error', 'string', 'ok']);
        assert.deepStrictEqual(capture.messages, ['Timeline data provider listener failed: listener boom', 'Timeline data provider listener failed: raw failure']);
        const throwingLog = new DataProviderRegistry({ log: () => { throw new Error('log failed'); } });
        let otherCalls = 0;
        throwingLog.onDidChange(() => { throw new Error('listener failed'); });
        throwingLog.onDidChange(() => { otherCalls += 1; });
        const disposer = throwingLog.register(provider({ id: 'b' }));
        assert.strictEqual(otherCalls, 1);
        disposer.dispose();
        assert.strictEqual(otherCalls, 2);
    });

    test('uses a listener snapshot when listeners change during emission', () => {
        const registry = new DataProviderRegistry();
        let aCalls = 0;
        let bCalls = 0;
        let cCalls = 0;
        const disposers: vscode.Disposable[] = [];
        registry.onDidChange(() => {
            aCalls += 1;
            if (aCalls === 1) {
                registry.onDidChange(() => { cCalls += 1; });
                disposers[0].dispose();
            }
        });
        disposers.push(registry.onDidChange(() => { bCalls += 1; }));
        const providerDisposer = registry.register(provider({ id: 'a' }));
        assert.deepStrictEqual([aCalls, bCalls, cCalls], [1, 1, 0]);
        providerDisposer.dispose();
        assert.deepStrictEqual([aCalls, bCalls, cCalls], [2, 1, 1]);
    });

    const invalidGroups: Array<{ message: string; values: unknown[] }> = [
        { message: 'Timeline data provider must be an object.', values: [null, undefined, [], 'provider', 42, () => true] },
        { message: 'Timeline data provider requires a non-empty id.', values: [provider({ id: undefined }), provider({ id: '' }), provider({ id: '   ' }), provider({ id: 7 }), throwingProvider('id')] },
        { message: 'Timeline data provider requires a non-empty displayName.', values: [provider({ displayName: undefined }), provider({ displayName: '' }), provider({ displayName: '\t ' }), provider({ displayName: true }), throwingProvider('displayName')] },
        { message: 'Timeline data provider requires a canHandle function.', values: [provider({ canHandle: undefined }), provider({ canHandle: 'nope' }), throwingProvider('canHandle')] },
        { message: 'Timeline data provider requires a provideData function.', values: [provider({ provideData: undefined }), provider({ provideData: 'nope' }), throwingProvider('provideData')] }
    ];

    for (const group of invalidGroups) {
        test(`rejects invalid providers: ${group.message}`, () => {
            for (const value of group.values) {
                const registry = new DataProviderRegistry();
                let events = 0;
                registry.onDidChange(() => { events += 1; });
                throwsMessage(() => { registry.register(value as TimelineDataProvider); }, group.message);
                assert.deepStrictEqual(registry.list(), []);
                assert.strictEqual(events, 0);
            }
        });
    }

    test('rejects duplicate trimmed ids without state change or event', () => {
        const registry = new DataProviderRegistry();
        const first = provider({ id: ' dup ', displayName: 'First' });
        const firstDisposer = registry.register(first);
        let events = 0;
        const listenerDisposer = registry.onDidChange(() => { events += 1; });
        throwsMessage(() => { registry.register(provider({ id: 'dup', displayName: 'Second' })); }, 'Timeline data provider "dup" is already registered.');
        assert.strictEqual(events, 0);
        assert.deepStrictEqual(registry.list(), [{ id: 'dup', displayName: 'First' }]);
        assert.strictEqual(registry.get('dup'), first);
        const otherCase = provider({ id: 'Dup', displayName: 'Case' });
        const otherDisposer = registry.register(otherCase);
        assert.strictEqual(events, 1);
        assert.strictEqual(registry.get('Dup'), otherCase);
        firstDisposer.dispose();
        listenerDisposer.dispose();
        otherDisposer.dispose();
    });

    test('unregister is idempotent and an old disposer cannot remove a re-registered id', () => {
        const registry = new DataProviderRegistry();
        let events = 0;
        const listenerDisposer = registry.onDidChange(() => { events += 1; });
        const second = provider({ id: 'same', displayName: 'Second' });
        const firstDisposer = registry.register(provider({ id: 'same', displayName: 'First' }));
        firstDisposer.dispose();
        assert.strictEqual(events, 2);
        assert.deepStrictEqual(registry.list(), []);
        firstDisposer.dispose();
        assert.strictEqual(events, 2);
        const secondDisposer = registry.register(second);
        firstDisposer.dispose();
        assert.strictEqual(events, 3);
        assert.strictEqual(registry.get('same'), second);
        secondDisposer.dispose();
        assert.strictEqual(events, 4);
        assert.deepStrictEqual(registry.list(), []);
        listenerDisposer.dispose();
        listenerDisposer.dispose();
    });
});

suite('DataProviderRegistry findProvider', () => {
    test('returns first match in order with receiver bound for sync and async checks', async () => {
        const registry = new DataProviderRegistry();
        const calls: string[] = [];
        const first = provider({ id: 'first', canHandle(this: TimelineDataProvider, resources: readonly vscode.Uri[]): boolean { calls.push(`first:${this.id}:${resources.length}`); return false; } });
        const second = provider({ id: 'second', canHandle(this: TimelineDataProvider, resources: readonly vscode.Uri[]): Promise<boolean> { calls.push(`second:${this.id}:${resources.length}`); return Promise.resolve(true); } });
        const third = provider({ id: 'third', canHandle(): boolean { calls.push('third'); return true; } });
        registry.register(first);
        registry.register(second);
        registry.register(third);
        assert.strictEqual(await registry.findProvider([uri('file:///a.gpx')]), second);
        assert.deepStrictEqual(calls, ['first:first:1', 'second:second:1']);
        const noMatch = new DataProviderRegistry();
        noMatch.register(provider({ id: 'no', canHandle: () => false }));
        assert.strictEqual(await noMatch.findProvider([uri('file:///a')]), null);
        assert.strictEqual(await new DataProviderRegistry().findProvider([uri('file:///a')]), null);
    });

    test('logs canHandle failures, skips them, and survives a throwing logger', async () => {
        const capture = createLog();
        const registry = new DataProviderRegistry({ log: capture.log });
        const throwing = provider({ id: 'error.provider', canHandle: () => { throw new Error('sync boom'); } });
        const rejecting = provider({ id: 'reject.provider', canHandle: () => Promise.reject('raw rejection') });
        const fallback = provider({ id: 'fallback', canHandle: () => true });
        registry.register(throwing);
        registry.register(rejecting);
        registry.register(fallback);
        assert.strictEqual(await registry.findProvider([uri('file:///a')]), fallback);
        assert.deepStrictEqual(capture.messages, ['[provider:error.provider] canHandle failed: sync boom', '[provider:reject.provider] canHandle failed: raw rejection']);
        const solo = new DataProviderRegistry({ log: capture.log });
        solo.register(throwing);
        assert.strictEqual(await solo.findProvider([uri('file:///a')]), null);
        const throwingLog = new DataProviderRegistry({ log: () => { throw new Error('log failed'); } });
        throwingLog.register(throwing);
        const secondFallback = provider({ id: 'fallback', canHandle: () => true });
        throwingLog.register(secondFallback);
        assert.strictEqual(await throwingLog.findProvider([uri('file:///a')]), secondFallback);
    });

    test('passes fresh resource array copies per provider and preserves caller array', async () => {
        const registry = new DataProviderRegistry();
        const original = [uri('file:///a'), uri('file:///b')];
        const received: string[][] = [];
        const refs: Array<readonly vscode.Uri[]> = [];
        registry.register(provider({
            id: 'mutator',
            canHandle(resources: readonly vscode.Uri[]): boolean {
                refs.push(resources);
                const mutable = resources as vscode.Uri[];
                mutable.push(uri('file:///extra'));
                mutable.shift();
                received.push([...resources].map((item) => item.toString()));
                return false;
            }
        }));
        const observer = provider({
            id: 'observer',
            canHandle(resources: readonly vscode.Uri[]): boolean {
                refs.push(resources);
                received.push([...resources].map((item) => item.toString()));
                return true;
            }
        });
        registry.register(observer);
        assert.strictEqual(await registry.findProvider(original), observer);
        assert.strictEqual(original.length, 2);
        assert.notStrictEqual(refs[0], original);
        assert.notStrictEqual(refs[1], original);
        assert.notStrictEqual(refs[0], refs[1]);
        assert.deepStrictEqual(received, [['file:///b', 'file:///extra'], ['file:///a', 'file:///b']]);
    });

    test('handles pre-cancellation, post-await cancellation, and between-provider cancellation', async () => {
        const pre = new DataProviderRegistry();
        let preCalls = 0;
        pre.register(provider({ id: 'a', canHandle: () => { preCalls += 1; return true; } }));
        assert.strictEqual(await pre.findProvider([uri('file:///a')], () => true), null);
        assert.strictEqual(preCalls, 0);
        const mid = new DataProviderRegistry();
        let cancelled = false;
        let midSecondCalls = 0;
        mid.register(provider({
            id: 'first',
            async canHandle(): Promise<boolean> {
                await Promise.resolve();
                cancelled = true;
                return true;
            }
        }));
        mid.register(provider({ id: 'second', canHandle: () => { midSecondCalls += 1; return true; } }));
        assert.strictEqual(await mid.findProvider([uri('file:///a')], () => cancelled), null);
        assert.strictEqual(midSecondCalls, 0);
        const between = new DataProviderRegistry();
        let predicateCalls = 0;
        let laterCalls = 0;
        between.register(provider({ id: 'first', canHandle: () => false }));
        between.register(provider({ id: 'second', canHandle: () => { laterCalls += 1; return true; } }));
        assert.strictEqual(await between.findProvider([uri('file:///a')], () => {
            predicateCalls += 1;
            return predicateCalls > 2;
        }), null);
        assert.strictEqual(laterCalls, 0);
        assert.strictEqual(predicateCalls, 3);
        const throwingPredicate = new DataProviderRegistry();
        const fallback = provider({ id: 'a', canHandle: () => true });
        throwingPredicate.register(fallback);
        assert.strictEqual(await throwingPredicate.findProvider([uri('file:///a')], () => { throw new Error('predicate failed'); }), fallback);
    });

    test('silently ignores a late rejection after cancellation', async () => {
        const capture = createLog();
        const registry = new DataProviderRegistry({ log: capture.log });
        const pendingCheck = createDeferred<boolean>();
        let cancelled = false;
        let secondCalls = 0;
        registry.register(provider({ id: 'first', canHandle: () => pendingCheck.promise }));
        registry.register(provider({ id: 'second', canHandle: () => { secondCalls += 1; return true; } }));
        const pending = registry.findProvider([uri('file:///a')], () => cancelled);
        cancelled = true;
        pendingCheck.reject(new Error('late reject'));
        assert.strictEqual(await pending, null);
        assert.strictEqual(secondCalls, 0);
        assert.deepStrictEqual(capture.messages, []);
    });

    test('uses a registration-order snapshot per call', async () => {
        const registry = new DataProviderRegistry();
        const pendingCheck = createDeferred<boolean>();
        let lateCalls = 0;
        registry.register(provider({ id: 'first', canHandle: () => pendingCheck.promise }));
        const second = provider({ id: 'second', canHandle: () => true });
        registry.register(second);
        const pending = registry.findProvider([uri('file:///a')]);
        registry.register(provider({ id: 'late', canHandle: () => { lateCalls += 1; return true; } }));
        pendingCheck.resolve(false);
        assert.strictEqual(await pending, second);
        assert.strictEqual(lateCalls, 0);
    });
});

suite('DataProviderRegistry buildData', () => {
    test('builds defaults: title, id, provider, sourceUri, and minimal items', () => {
        const { registry, provider: p } = registered({ id: ' example.gpx ', displayName: ' GPX tracks ' });
        const result = registry.buildData(p, [uri('file:///a.gpx')], { items: [{ start: 0, end: 1 }] });
        assert.deepStrictEqual(result, {
            id: 'provider:example.gpx:file:///a.gpx', title: 'GPX tracks', sourceKind: 'provider', sourceUri: 'file:///a.gpx',
            provider: { id: 'example.gpx', displayName: 'GPX tracks' },
            items: [{ id: 'provider:example.gpx:file:///a.gpx:1', label: 'Item 1', lane: 'Events', start: 0, end: 1 }]
        });
    });

    test('uses multi-resource default id without default sourceUri and honors overrides', () => {
        const { registry, provider: p } = registered({ id: 'example.gpx', displayName: 'GPX tracks' });
        const resources = [uri('file:///a.gpx'), uri('file:///b.gpx')];
        const minimal = registry.buildData(p, resources, { items: [{ start: 0, end: 1 }, { start: 2, end: 3 }] });
        assert.strictEqual(minimal.id, 'provider:example.gpx:file:///a.gpx,file:///b.gpx');
        assert.strictEqual(minimal.title, 'GPX tracks');
        assert.strictEqual('sourceUri' in minimal, false);
        assert.strictEqual('domain' in minimal, false);
        assert.deepStrictEqual(minimal.items.map((item) => [item.id, item.label, item.lane]), [
            ['provider:example.gpx:file:///a.gpx,file:///b.gpx:1', 'Item 1', 'Events'],
            ['provider:example.gpx:file:///a.gpx,file:///b.gpx:2', 'Item 2', 'Events']
        ]);
        const overridden = registry.buildData(p, resources, {
            id: ' custom-id ', title: ' Custom title ', sourceUri: ' file:///custom.gpx ', domain: { start: 1, end: 9 },
            items: [{ id: ' i1 ', label: ' First ', lane: ' Lane ', start: 4, end: 2, color: ' red ', category: ' cat ', sourceLine: 3, sourceUri: ' uri ' }]
        });
        assert.deepStrictEqual(overridden, {
            id: 'custom-id', title: 'Custom title', sourceKind: 'provider', sourceUri: 'file:///custom.gpx',
            provider: { id: 'example.gpx', displayName: 'GPX tracks' }, domain: { start: 1, end: 9 },
            items: [{ id: 'i1', label: 'First', lane: 'Lane', start: 2, end: 4, color: 'red', category: 'cat', sourceLine: 3, sourceUri: 'uri' }]
        });
    });

    test('ignores spoofed sourceKind/provider and falls back for blank or non-string fields', () => {
        const { registry, provider: p } = registered({ id: 'example.gpx', displayName: 'GPX tracks' });
        const contributed: Record<string, unknown> = { id: '   ', title: '', sourceUri: '  ', provider: { id: 'evil', displayName: 'Evil' }, items: [{ start: 0, end: 1 }] };
        throwingGetter(contributed, 'sourceKind');
        const result = registry.buildData(p, [uri('file:///a.gpx')], contributed);
        assert.strictEqual(result.id, 'provider:example.gpx:file:///a.gpx');
        assert.strictEqual(result.title, 'GPX tracks');
        assert.strictEqual(result.sourceKind, 'provider');
        assert.strictEqual(result.sourceUri, 'file:///a.gpx');
        assert.deepStrictEqual(result.provider, { id: 'example.gpx', displayName: 'GPX tracks' });
        const nonString = registry.buildData(p, [uri('file:///a.gpx')], { id: 42, title: false, sourceUri: null, items: [{ start: 0, end: 1 }] });
        assert.strictEqual(nonString.id, 'provider:example.gpx:file:///a.gpx');
        assert.strictEqual(nonString.title, 'GPX tracks');
        assert.strictEqual(nonString.sourceUri, 'file:///a.gpx');
    });

    test('uses supplied resourceStrings without toString and falls back on length mismatch', () => {
        const { registry, provider: p } = registered({ id: 'example.gpx', displayName: 'GPX tracks' });
        const counter = { count: 0 };
        const countingUri = uri('file:///actual.gpx', counter);
        const cached = registry.buildData(p, [countingUri], { items: [{ start: 0, end: 1 }] }, ['file:///cached.gpx']);
        assert.strictEqual(counter.count, 0);
        assert.strictEqual(cached.id, 'provider:example.gpx:file:///cached.gpx');
        assert.strictEqual(cached.sourceUri, 'file:///cached.gpx');
        const mismatch = registry.buildData(p, [countingUri], { items: [{ start: 0, end: 1 }] }, ['file:///cached.gpx', 'file:///other.gpx']);
        assert.strictEqual(counter.count, 1);
        assert.strictEqual(mismatch.id, 'provider:example.gpx:file:///actual.gpx');
        assert.strictEqual(mismatch.sourceUri, 'file:///actual.gpx');
    });

    test('uses registered metadata snapshot after provider mutation and unregister', () => {
        const { registry, provider: p, disposer } = registered({ id: ' p1 ', displayName: ' Name ' });
        throwingGetter(p, 'id');
        throwingGetter(p, 'displayName');
        const resources = [uri('file:///a')];
        const before = registry.buildData(p, resources, { items: [{ start: 0, end: 1 }] });
        assert.strictEqual(before.id, 'provider:p1:file:///a');
        assert.strictEqual(before.title, 'Name');
        assert.deepStrictEqual(before.provider, { id: 'p1', displayName: 'Name' });
        disposer.dispose();
        const after = registry.buildData(p, resources, { items: [{ start: 0, end: 1 }] });
        assert.strictEqual(after.id, 'provider:p1:file:///a');
        assert.strictEqual(after.title, 'Name');
        assert.deepStrictEqual(after.provider, { id: 'p1', displayName: 'Name' });
    });

    test('derives trimmed metadata defensively for unregistered direct calls', () => {
        const registry = new DataProviderRegistry();
        const direct = provider({ id: ' direct ', displayName: ' Direct ' });
        const result = registry.buildData(direct, [uri('file:///a')], { items: [{ start: 0, end: 1 }] });
        assert.deepStrictEqual(result.provider, { id: 'direct', displayName: 'Direct' });
        assert.strictEqual(result.title, 'Direct');
        assert.strictEqual(result.id, 'provider:direct:file:///a');
        throwsMessage(() => {
            registry.buildData(provider({ id: 'bad-id', displayName: '   ' }), [uri('file:///a')], { items: [{ start: 0, end: 1 }] });
        }, 'Provider "bad-id" returned invalid timeline data.');
        throwsMessage(() => {
            registry.buildData(provider({ id: undefined, displayName: 'Name' }), [uri('file:///a')], { items: [{ start: 0, end: 1 }] });
        }, 'Provider "unknown" returned invalid timeline data.');
        const throwing = provider({ id: 'throwing' });
        throwingGetter(throwing, 'displayName');
        throwsMessage(() => {
            registry.buildData(throwing, [uri('file:///a')], { items: [{ start: 0, end: 1 }] });
        }, 'Provider "throwing" returned invalid timeline data.');
        const throwingId = throwingProvider('id');
        throwsMessage(() => {
            registry.buildData(throwingId, [uri('file:///a')], { items: [{ start: 0, end: 1 }] });
        }, 'Provider "unknown" returned invalid timeline data.');
    });

    test('drops invalid items, dedupes ids, and preserves valid optional fields', () => {
        const { registry, provider: p } = registered({ id: 'p', displayName: 'P' });
        const result = registry.buildData(p, [uri('file:///a')], {
            items: [
                { start: 0, end: 1 },
                { id: 'dup', label: ' A ', lane: ' L ', start: 4, end: 3, color: 'red', category: 'cat', sourceLine: 5, sourceUri: 'uri' },
                { id: 'dup', start: 2, end: 3 },
                { start: NaN, end: 1 },
                { id: 'missing-range' },
                null,
                'bad'
            ]
        });
        assert.strictEqual(result.items.length, 3);
        assert.strictEqual(result.items[0].id, 'provider:p:file:///a:1');
        assert.deepStrictEqual(result.items[1], { id: 'dup', label: 'A', lane: 'L', start: 3, end: 4, color: 'red', category: 'cat', sourceLine: 5, sourceUri: 'uri' });
        assert.strictEqual(result.items[2].id, 'dup-2');
    });

    test('preserves valid domain and omits invalid domains without fabricating', () => {
        const { registry, provider: p } = registered({ id: 'p', displayName: 'P' });
        const resources = [uri('file:///a')];
        const valid = registry.buildData(p, resources, { domain: { start: 1, end: 5 }, items: [{ start: 0, end: 1 }] });
        assert.deepStrictEqual(valid.domain, { start: 1, end: 5 });
        const invalidDomains: unknown[] = [undefined, null, 'bad', [1, 5], { start: 5, end: 1 }, { start: 2, end: 2 }, { start: 0, end: Infinity }, { start: NaN, end: 1 }];
        for (const domain of invalidDomains) {
            const result = registry.buildData(p, resources, { domain, items: [{ start: 0, end: 1 }] });
            assert.strictEqual('domain' in result, false);
        }
    });

    test('throws exact invalid-data errors for malformed input, throwing reads, and bad URIs', () => {
        const { registry, provider: p } = registered({ id: 'p', displayName: 'P' });
        const resources = [uri('file:///a')];
        const throwingGetterInput = (property: string): Record<string, unknown> => {
            const object: Record<string, unknown> = { id: 'id', title: 'Title', sourceUri: 'uri', domain: { start: 0, end: 1 }, items: [{ start: 0, end: 1 }] };
            throwingGetter(object, property);
            return object;
        };
        const throwingItem: Record<string, unknown> = { start: 0, end: 1 };
        throwingGetter(throwingItem, 'label');
        const malformed: unknown[] = [undefined, null, [], 'string', 42, {}, { items: 'not-array' }, { items: null }, throwingGetterInput('items'), throwingGetterInput('id'), throwingGetterInput('title'), throwingGetterInput('sourceUri'), throwingGetterInput('domain'), { items: [throwingItem] }];
        for (const contributed of malformed) {
            throwsMessage(() => {
                registry.buildData(p, resources, contributed);
            }, 'Provider "p" returned invalid timeline data.');
        }
        const invalidResources: unknown[] = [{ toString: 'nope' }, { toString() { throw new Error('uri failed'); } }, { toString() { return 42; } }, null];
        for (const resource of invalidResources) {
            throwsMessage(() => {
                registry.buildData(p, [resource as vscode.Uri], { items: [{ start: 0, end: 1 }] });
            }, 'Provider "p" returned invalid timeline data.');
        }
    });

    test('throws exact no-valid-items errors for empty or all-invalid items', () => {
        const { registry, provider: p } = registered({ id: 'p', displayName: 'P' });
        const resources = [uri('file:///a')];
        const contributions: unknown[] = [{ items: [] }, { items: [{ start: 'x', end: 1 }, null, { id: 'missing' }] }];
        for (const contributed of contributions) {
            throwsMessage(() => {
                registry.buildData(p, resources, contributed);
            }, 'Provider "p" returned no valid timeline items.');
        }
    });

    test('does not mutate contributed data or its items array', () => {
        const { registry, provider: p } = registered({ id: 'p', displayName: 'P' });
        const item: Record<string, unknown> = { start: 1, end: 2 };
        const items: Record<string, unknown>[] = [item];
        Object.freeze(item);
        Object.freeze(items);
        const contributed: Record<string, unknown> = { id: 'contributed', title: 'Contributed', sourceKind: 'api', provider: { id: 'evil', displayName: 'Evil' }, items };
        Object.freeze(contributed);
        const result = registry.buildData(p, [uri('file:///a')], contributed);
        assert.strictEqual(result.id, 'contributed');
        assert.strictEqual(result.sourceKind, 'provider');
        assert.deepStrictEqual(contributed, { id: 'contributed', title: 'Contributed', sourceKind: 'api', provider: { id: 'evil', displayName: 'Evil' }, items });
        assert.deepStrictEqual(result.items, [{ id: 'contributed:1', label: 'Item 1', lane: 'Events', start: 1, end: 2 }]);
    });
});

suite('DataProviderRegistry disposal', () => {
    test('clears state, makes surfaces inert, and throws on later register', async () => {
        const registry = new DataProviderRegistry();
        const providerDisposer = registry.register(provider({ id: 'a', displayName: 'A' }));
        let listenerCalls = 0;
        const listenerDisposer = registry.onDidChange(() => { listenerCalls += 1; });
        registry.dispose();
        assert.deepStrictEqual(registry.list(), []);
        assert.strictEqual(registry.get('a'), undefined);
        assert.strictEqual(await registry.findProvider([uri('file:///a')]), null);
        assert.strictEqual(listenerCalls, 0);
        const lateListener = registry.onDidChange(() => { listenerCalls += 1; });
        lateListener.dispose();
        lateListener.dispose();
        throwsMessage(() => {
            registry.register(provider({ id: 'a', displayName: 'A' }));
        }, 'Timeline data provider registry has been disposed.');
        throwsMessage(() => {
            registry.register(null as unknown as TimelineDataProvider);
        }, 'Timeline data provider registry has been disposed.');
        providerDisposer.dispose();
        providerDisposer.dispose();
        listenerDisposer.dispose();
        registry.dispose();
        assert.deepStrictEqual(registry.list(), []);
        assert.strictEqual(registry.get('a'), undefined);
        assert.strictEqual(listenerCalls, 0);
    });

    test('stops notifying remaining snapshot listeners when disposed mid-emission', () => {
        const registry = new DataProviderRegistry();
        let laterCalls = 0;
        registry.onDidChange(() => { registry.dispose(); });
        registry.onDidChange(() => { laterCalls += 1; });
        registry.register(provider({ id: 'a' }));
        assert.strictEqual(laterCalls, 0);
        assert.deepStrictEqual(registry.list(), []);
    });
});
