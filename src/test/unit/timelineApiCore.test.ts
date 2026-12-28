import * as assert from 'assert';
import type * as vscode from 'vscode';
import type {
    ContributedTimelineData,
    ShowResourcesResult,
    TimelineApi,
    TimelineDataProvider,
    TimelineSelectionEvent
} from '../../services/apiTypes.js';
import type { CancellationSource } from '../../services/timelineApiCore.js';
import { createTimelineApiCore } from '../../services/timelineApiCore.js';
import { createEmptyTimelineData } from '../../services/emptyTimeline.js';
import type { RangeChangeSource } from '../../shared/protocol.js';
import type { TimeRange, TimelineData, TimelineItem } from '../../shared/timelineTypes.js';
import type { TimelineControllerOptions } from '../../timeline/timelineController.js';
import { TimelineController } from '../../timeline/timelineController.js';

interface FakeSource extends CancellationSource {
    cancelCalls: number;
    disposeCalls: number;
}

interface Deferred<T> {
    promise: Promise<T>;
    resolve(value: T): void;
    reject(error: unknown): void;
}

function createCancellationFactory(): { sources: FakeSource[]; create: () => CancellationSource } {
    const sources: FakeSource[] = [];
    const create = (): CancellationSource => {
        const fakeToken = { isCancellationRequested: false };
        const token = fakeToken as unknown as vscode.CancellationToken;
        const source: FakeSource = {
            token,
            cancelCalls: 0,
            disposeCalls: 0,
            cancel(): void {
                source.cancelCalls += 1;
                fakeToken.isCancellationRequested = true;
            },
            dispose(): void {
                source.disposeCalls += 1;
            }
        };
        sources.push(source);
        return source;
    };
    return { sources, create };
}

function createDeferred<T>(): Deferred<T> {
    let resolveFn: (value: T) => void = () => undefined;
    let rejectFn: (error: unknown) => void = () => undefined;
    const promise = new Promise<T>((resolve, reject) => {
        resolveFn = resolve;
        rejectFn = reject;
    });
    return { promise, resolve: resolveFn, reject: rejectFn };
}

function createItem(id: string, start: number, end: number): TimelineItem {
    return { id, label: id, lane: 'Lane A', start, end };
}

function createData(overrides: Partial<TimelineData> = {}): TimelineData {
    return {
        id: 'trace-1',
        title: 'Trace One',
        sourceKind: 'selection',
        domain: { start: 0, end: 10 },
        items: [createItem('a', 1, 2), createItem('b', 3, 4), createItem('c', 5, 6)],
        ...overrides
    };
}

function createController(overrides: Partial<TimelineControllerOptions> = {}): TimelineController {
    return new TimelineController({ initialData: createData(), ...overrides });
}

function createHarness(controller: TimelineController = createController()) {
    const cancelFactory = createCancellationFactory();
    const messages: string[] = [];
    let revealCalls = 0;
    const handle = createTimelineApiCore({
        controller,
        createCancellationSource: cancelFactory.create,
        reveal: () => {
            revealCalls += 1;
            return Promise.resolve();
        },
        log: (message: string) => {
            messages.push(message);
        }
    });
    return {
        api: handle.api,
        handle,
        controller,
        sources: cancelFactory.sources,
        messages,
        getRevealCalls: (): number => revealCalls
    };
}

function collectSelectionEvents(api: TimelineApi): TimelineSelectionEvent[] {
    const events: TimelineSelectionEvent[] = [];
    api.onDidChangeSelection((event) => {
        events.push(event);
    });
    return events;
}

function uri(value: string): vscode.Uri {
    return {
        toString(): string {
            return value;
        }
    } as unknown as vscode.Uri;
}

function createProvider(overrides: Partial<TimelineDataProvider> = {}): TimelineDataProvider {
    return {
        id: 'test.provider',
        displayName: 'Test Provider',
        canHandle: () => true,
        provideData: () => ({ items: [{ start: 0, end: 1 }] }),
        ...overrides
    };
}

function createDeferredProvider() {
    const deferred = createDeferred<ContributedTimelineData>();
    const started = createDeferred<void>();
    let canHandleCalls = 0;
    let provideDataCalls = 0;
    const provider = createProvider({
        canHandle: () => {
            canHandleCalls += 1;
            return true;
        },
        provideData: () => {
            provideDataCalls += 1;
            started.resolve(undefined);
            return deferred.promise;
        }
    });
    return {
        provider,
        deferred,
        started: started.promise,
        getCanHandleCalls: (): number => canHandleCalls,
        getProvideDataCalls: (): number => provideDataCalls
    };
}

function createThrowingGetter(object: Record<string, unknown>, property: string): void {
    Object.defineProperty(object, property, {
        configurable: true,
        enumerable: true,
        get(): never {
            throw new Error(`${property} failed`);
        }
    });
}

suite('Timeline API core surface', () => {
    test('exposes apiVersion 1 and the full method shape', () => {
        const { api } = createHarness();
        assert.strictEqual(api.apiVersion, 1);
        assert.strictEqual(typeof api.setData, 'function');
        assert.strictEqual(typeof api.getData, 'function');
        assert.strictEqual(typeof api.getSelection, 'function');
        assert.strictEqual(typeof api.getSelectedItems, 'function');
        assert.strictEqual(typeof api.setSelection, 'function');
        assert.strictEqual(typeof api.clearSelection, 'function');
        assert.strictEqual(typeof api.onDidChangeData, 'function');
        assert.strictEqual(typeof api.onDidChangeSelection, 'function');
        assert.strictEqual(typeof api.registerDataProvider, 'function');
        assert.strictEqual(typeof api.getDataProviders, 'function');
        assert.strictEqual(typeof api.onDidChangeDataProviders, 'function');
        assert.strictEqual(typeof api.showResources, 'function');
        assert.strictEqual(typeof api.reveal, 'function');
    });
});

suite('Timeline API core setData', () => {
    test('forces api sourceKind, preserves valid titles, and drops provider metadata', () => {
        const { api, controller } = createHarness();
        const input: TimelineData = {
            id: 'custom',
            title: 'Custom Title',
            sourceKind: 'provider',
            provider: { id: 'p', displayName: 'P' },
            domain: { start: 0, end: 5 },
            items: [createItem('i1', 1, 2)]
        };
        api.setData(input);
        const stored = api.getData();
        assert.strictEqual(stored, controller.getData());
        assert.strictEqual(stored.sourceKind, 'api');
        assert.strictEqual(stored.title, 'Custom Title');
        assert.strictEqual(stored.id, 'custom');
        assert.strictEqual(stored.provider, undefined);
        api.setData({ items: [createItem('i2', 2, 3)] } as unknown as TimelineData);
        assert.strictEqual(api.getData().title, 'Timeline API');
        assert.strictEqual(api.getData().sourceKind, 'api');
        api.setData({ title: '   ', items: [createItem('i3', 2, 3)] } as unknown as TimelineData);
        assert.strictEqual(api.getData().title, 'Timeline API');
    });

    test('ignores malformed or throwing-getter input without state or events', () => {
        const { api } = createHarness();
        assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
        const beforeData = api.getData();
        const beforeSelection = api.getSelection();
        let dataEvents = 0;
        let selectionEvents = 0;
        api.onDidChangeData(() => {
            dataEvents += 1;
        });
        api.onDidChangeSelection(() => {
            selectionEvents += 1;
        });
        const throwingInput: Record<string, unknown> = { items: [] };
        createThrowingGetter(throwingInput, 'title');
        const malformedInputs: unknown[] = [null, undefined, [], 42, 'text', throwingInput];
        for (const input of malformedInputs) {
            assert.doesNotThrow(() => {
                api.setData(input as TimelineData);
            });
        }
        assert.strictEqual(api.getData(), beforeData);
        assert.deepStrictEqual(api.getSelection(), beforeSelection);
        assert.strictEqual(dataEvents, 0);
        assert.strictEqual(selectionEvents, 0);
    });

    test('does not supersede in-flight calls for malformed input', async () => {
        const harness = createHarness();
        const { api } = harness;
        const deferredProvider = createDeferredProvider();
        api.registerDataProvider(deferredProvider.provider);
        const pending = api.showResources([uri('res')]);
        await deferredProvider.started;
        assert.strictEqual(deferredProvider.getProvideDataCalls(), 1);
        const source = harness.sources[0];
        assert.ok(source);
        const throwingInput: Record<string, unknown> = { items: [] };
        createThrowingGetter(throwingInput, 'items');
        const malformedInputs: unknown[] = [null, undefined, [], 7, 'text', throwingInput];
        for (const input of malformedInputs) {
            api.setData(input as TimelineData);
        }
        assert.strictEqual(source.cancelCalls, 0);
        assert.strictEqual(source.token.isCancellationRequested, false);
        deferredProvider.deferred.resolve({ items: [{ start: 0, end: 1 }] });
        const result = await pending;
        assert.strictEqual(result.status, 'shown');
    });

    test('valid setData cancels in-flight showResources calls', async () => {
        const harness = createHarness();
        const { api } = harness;
        const deferredProvider = createDeferredProvider();
        api.registerDataProvider(deferredProvider.provider);
        const pending = api.showResources([uri('res')]);
        await deferredProvider.started;
        const source = harness.sources[0];
        assert.ok(source);
        api.setData(createData({ id: 'api-data' }));
        assert.ok(source.cancelCalls >= 1);
        assert.strictEqual(source.token.isCancellationRequested, true);
        deferredProvider.deferred.resolve({ items: [{ start: 0, end: 1 }] });
        const result: ShowResourcesResult = await pending;
        assert.deepStrictEqual(result, { status: 'cancelled' });
        assert.strictEqual(api.getData().id, 'api-data');
    });
});

suite('Timeline API core selection reads', () => {
    test('getSelection returns a fresh copy', () => {
        const { api } = createHarness(createController({ initialRange: { start: 2, end: 5 } }));
        const first = api.getSelection();
        const second = api.getSelection();
        assert.deepStrictEqual(first, { start: 2, end: 5 });
        assert.notStrictEqual(first, second);
        assert.ok(first);
        first.start = 99;
        first.end = 100;
        assert.deepStrictEqual(api.getSelection(), { start: 2, end: 5 });
    });

    test('getSelectedItems returns a fresh sorted array with shared item objects', () => {
        const data = createData({
            items: [createItem('c', 5, 6), createItem('a', 1, 2), createItem('b', 3, 4)]
        });
        const controller = new TimelineController({ initialData: data, initialRange: { start: 0, end: 10 } });
        const { api } = createHarness(controller);
        const first = api.getSelectedItems();
        const second = api.getSelectedItems();
        assert.deepStrictEqual(first.map((item) => item.id), ['a', 'b', 'c']);
        assert.notStrictEqual(first, second);
        assert.strictEqual(first[0], data.items[1]);
        assert.strictEqual(first[1], data.items[2]);
        assert.strictEqual(first[2], data.items[0]);
        first.push(createItem('extra', 0, 10));
        assert.strictEqual(api.getSelectedItems().length, 3);
    });

    test('getData returns the shared internal reference', () => {
        const { api, controller } = createHarness();
        const first = api.getData();
        assert.strictEqual(first, controller.getData());
        assert.strictEqual(api.getData(), first);
        api.setData(createData({ id: 'trace-2' }));
        assert.strictEqual(api.getData(), controller.getData());
        assert.strictEqual(api.getData().id, 'trace-2');
    });
});

suite('Timeline API core setSelection', () => {
    test('applies and clamps a valid range, returning true and emitting an event', () => {
        const { api, controller } = createHarness();
        const events = collectSelectionEvents(api);
        assert.strictEqual(api.setSelection({ start: -5, end: 2 }), true);
        assert.deepStrictEqual(api.getSelection(), { start: 0, end: 2 });
        assert.deepStrictEqual(controller.getRange(), { start: 0, end: 2 });
        assert.strictEqual(events.length, 1);
        assert.deepStrictEqual(events[0].range, { start: 0, end: 2 });
        assert.deepStrictEqual(events[0].items.map((item) => item.id), ['a']);
        assert.strictEqual(events[0].items[0], controller.getData().items[0]);
        assert.strictEqual(events[0].source, 'api');
        assert.strictEqual(events[0].dataId, 'trace-1');
        assert.strictEqual(events[0].windowChanged, true);
        assert.strictEqual(api.setSelection({ start: 8, end: 20 }), true);
        assert.deepStrictEqual(api.getSelection(), { start: 8, end: 10 });
        assert.deepStrictEqual(events[1].items, []);
        assert.strictEqual(events[1].windowChanged, true);
    });

    test('ignores invalid input, preserves an active range, and returns false', () => {
        const { api } = createHarness();
        assert.strictEqual(api.setSelection({ start: 4, end: 5 }), true);
        const events = collectSelectionEvents(api);
        const throwingRange: Record<string, unknown> = { end: 2 };
        createThrowingGetter(throwingRange, 'start');
        const invalidInputs: unknown[] = [
            undefined,
            42,
            'range',
            [],
            {},
            { start: Number.NaN, end: 2 },
            { start: 0, end: Number.POSITIVE_INFINITY },
            { start: 2, end: 2 },
            { start: 2, end: 1 },
            { start: 20, end: 30 },
            { start: -5, end: -1 },
            throwingRange
        ];
        for (const input of invalidInputs) {
            assert.strictEqual(api.setSelection(input as TimeRange | null), false);
            assert.deepStrictEqual(api.getSelection(), { start: 4, end: 5 });
        }
        assert.strictEqual(events.length, 0);
    });

    test('clears only for exact null with clear source and matches clearSelection', () => {
        const { api } = createHarness();
        const events = collectSelectionEvents(api);
        assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
        assert.strictEqual(api.setSelection(null), true);
        assert.strictEqual(api.getSelection(), null);
        assert.strictEqual(events.length, 2);
        assert.deepStrictEqual(events[1], {
            range: null,
            items: [],
            source: 'clear',
            dataId: 'trace-1',
            windowChanged: true
        });
        assert.strictEqual(api.setSelection(null), true);
        assert.strictEqual(events.length, 2);
        assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
        api.clearSelection();
        assert.strictEqual(api.getSelection(), null);
        assert.strictEqual(events.length, 4);
        assert.deepStrictEqual(events[3], events[1]);
        api.clearSelection();
        assert.strictEqual(events.length, 4);
    });

    test('treats equal and clamped-equal ranges as true no-ops without events', () => {
        const { api } = createHarness();
        const events = collectSelectionEvents(api);
        assert.strictEqual(api.setSelection({ start: 0, end: 2 }), true);
        assert.strictEqual(api.setSelection({ start: 0, end: 2 }), true);
        assert.strictEqual(api.setSelection({ start: -5, end: 2 }), true);
        assert.strictEqual(events.length, 1);
        assert.deepStrictEqual(api.getSelection(), { start: 0, end: 2 });
    });

    test('accepts overlapping input on empty data with derived domain and zero items', () => {
        const emptyController = new TimelineController({ initialData: createEmptyTimelineData() });
        const { api } = createHarness(emptyController);
        const events = collectSelectionEvents(api);
        assert.deepStrictEqual(emptyController.getDomain(), { start: 0, end: 1 });
        assert.strictEqual(api.setSelection({ start: 0.25, end: 0.75 }), true);
        assert.deepStrictEqual(api.getSelection(), { start: 0.25, end: 0.75 });
        assert.deepStrictEqual(api.getSelectedItems(), []);
        assert.strictEqual(events.length, 1);
        assert.deepStrictEqual(events[0], {
            range: { start: 0.25, end: 0.75 },
            items: [],
            source: 'api',
            dataId: 'empty-timeline',
            windowChanged: true
        });
        assert.strictEqual(api.setSelection({ start: -1, end: 2 }), true);
        assert.deepStrictEqual(api.getSelection(), { start: 0, end: 1 });
    });

    test('does not cancel in-flight showResources calls', async () => {
        const harness = createHarness();
        const { api } = harness;
        const deferredProvider = createDeferredProvider();
        api.registerDataProvider(deferredProvider.provider);
        const pending = api.showResources([uri('res')]);
        await deferredProvider.started;
        const source = harness.sources[0];
        assert.ok(source);
        assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
        assert.strictEqual(source.cancelCalls, 0);
        assert.strictEqual(source.token.isCancellationRequested, false);
        deferredProvider.deferred.resolve({ items: [{ start: 0, end: 1 }] });
        const result = await pending;
        assert.strictEqual(result.status, 'shown');
    });
});

suite('Timeline API core events', () => {
    test('emits a windowChanged false selection event for a data-only api change while range is null', () => {
        const { api } = createHarness();
        const dataEvents: TimelineData[] = [];
        api.onDidChangeData((data) => {
            dataEvents.push(data);
        });
        const selectionEvents = collectSelectionEvents(api);
        api.setData(createData({ id: 'trace-2' }));
        assert.strictEqual(dataEvents.length, 1);
        assert.strictEqual(dataEvents[0], api.getData());
        assert.deepStrictEqual(dataEvents[0], api.getData());
        assert.strictEqual(selectionEvents.length, 1);
        assert.deepStrictEqual(selectionEvents[0], {
            range: null,
            items: [],
            source: 'api',
            dataId: 'trace-2',
            windowChanged: false
        });
    });

    test('resets an active range when loading new data and reports windowChanged true', () => {
        const { api } = createHarness();
        assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
        const events = collectSelectionEvents(api);
        api.setData(createData({ id: 'trace-2' }));
        assert.strictEqual(events.length, 1);
        assert.deepStrictEqual(events[0], {
            range: null,
            items: [],
            source: 'api',
            dataId: 'trace-2',
            windowChanged: true
        });
        assert.strictEqual(events[0].dataId, api.getData().id);
    });

    test('enriches events from direct controller host, editor, and provider changes', () => {
        const cases: Array<{
            name: string;
            action: (controller: TimelineController, data: TimelineData) => void;
            source: RangeChangeSource;
        }> = [
            {
                name: 'host setData',
                action: (controller, data) => controller.setData(data, { origin: 'host' }),
                source: 'host'
            },
            {
                name: 'editor setData',
                action: (controller, data) => controller.setData(data, { origin: 'editor' }),
                source: 'editor'
            },
            {
                name: 'provider setData',
                action: (controller, data) => controller.setData(data, { origin: 'provider', notice: null }),
                source: 'provider'
            },
            {
                name: 'host setRange',
                action: (controller) => controller.setRange({ start: 2, end: 6 }),
                source: 'host'
            },
            {
                name: 'editor setRange',
                action: (controller) => controller.setRange({ start: 2, end: 6 }, { origin: 'editor' }),
                source: 'editor'
            },
            {
                name: 'provider setRange',
                action: (controller) => controller.setRange({ start: 2, end: 6 }, { origin: 'provider' }),
                source: 'provider'
            },
            {
                name: 'provider clearRange',
                action: (controller) => controller.clearRange({ origin: 'provider' }),
                source: 'clear'
            }
        ];
        for (const testCase of cases) {
            const controller = createController({ initialRange: { start: 1, end: 2 } });
            const { api } = createHarness(controller);
            const events = collectSelectionEvents(api);
            testCase.action(controller, createData({ id: 'trace-2' }));
            assert.strictEqual(events.length, 1, testCase.name);
            const event = events[0];
            assert.strictEqual(event.source, testCase.source, testCase.name);
            assert.strictEqual(event.dataId, controller.getData().id, testCase.name);
            assert.strictEqual(event.windowChanged, true, testCase.name);
            assert.deepStrictEqual(event.range, controller.getRange(), testCase.name);
            assert.deepStrictEqual(event.items, controller.getSelectedItems(), testCase.name);
        }
    });
});

