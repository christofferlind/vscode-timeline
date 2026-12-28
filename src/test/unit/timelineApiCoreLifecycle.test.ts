import * as assert from 'assert';
import type * as vscode from 'vscode';
import type {
    ContributedTimelineData,
    TimelineDataProvider,
    TimelineSelectionEvent
} from '../../services/apiTypes.js';
import type { CancellationSource } from '../../services/timelineApiCore.js';
import { createTimelineApiCore } from '../../services/timelineApiCore.js';
import type { TimelineData, TimelineItem } from '../../shared/timelineTypes.js';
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

suite('Timeline API core listeners', () => {
    test('iterates a snapshot when listeners are added or removed during emission', () => {
        const addedHarness = createHarness();
        const addedCalls: string[] = [];
        addedHarness.api.onDidChangeSelection(() => {
            addedCalls.push('first');
            if (addedCalls.length === 1) {
                addedHarness.api.onDidChangeSelection(() => {
                    addedCalls.push('late');
                });
            }
        });
        addedHarness.api.setSelection({ start: 1, end: 2 });
        assert.deepStrictEqual(addedCalls, ['first']);
        addedHarness.api.setSelection({ start: 2, end: 3 });
        assert.deepStrictEqual(addedCalls, ['first', 'first', 'late']);

        const removedHarness = createHarness();
        let firstCalls = 0;
        let secondCalls = 0;
        let secondSubscription: vscode.Disposable = { dispose(): void { return; } };
        removedHarness.api.onDidChangeSelection(() => {
            firstCalls += 1;
            secondSubscription.dispose();
        });
        secondSubscription = removedHarness.api.onDidChangeSelection(() => {
            secondCalls += 1;
        });
        removedHarness.api.setSelection({ start: 1, end: 2 });
        assert.strictEqual(firstCalls, 1);
        assert.strictEqual(secondCalls, 1);
        removedHarness.api.setSelection({ start: 2, end: 3 });
        assert.strictEqual(firstCalls, 2);
        assert.strictEqual(secondCalls, 1);
    });

    test('stops notifying after unsubscribe and tolerates repeated disposal', () => {
        const { api } = createHarness();
        const events: TimelineSelectionEvent[] = [];
        const subscription = api.onDidChangeSelection((event) => {
            events.push(event);
        });
        assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
        subscription.dispose();
        subscription.dispose();
        assert.strictEqual(api.setSelection({ start: 2, end: 3 }), true);
        assert.strictEqual(events.length, 1);
    });

    test('isolates throwing data listeners, logs them, and keeps notifying', () => {
        const { api, messages } = createHarness();
        api.onDidChangeData(() => {
            throw new Error('data boom');
        });
        let remainingCalls = 0;
        api.onDidChangeData(() => {
            remainingCalls += 1;
        });
        assert.doesNotThrow(() => {
            api.setData(createData({ id: 'trace-2' }));
        });
        assert.strictEqual(remainingCalls, 1);
        assert.ok(messages.includes('Timeline API listener failed: data boom'));
        assert.strictEqual(api.getData().id, 'trace-2');
    });

    test('isolates throwing selection listeners, logs them, and keeps notifying', () => {
        const { api, messages } = createHarness();
        api.onDidChangeSelection(() => {
            throw new Error('selection boom');
        });
        let remainingCalls = 0;
        api.onDidChangeSelection(() => {
            remainingCalls += 1;
        });
        let result = false;
        let thrown: unknown;
        try {
            result = api.setSelection({ start: 1, end: 2 });
        } catch (error) {
            thrown = error;
        }
        assert.strictEqual(thrown, undefined);
        assert.strictEqual(result, true);
        assert.strictEqual(remainingCalls, 1);
        assert.ok(messages.includes('Timeline API listener failed: selection boom'));
        assert.deepStrictEqual(api.getSelection(), { start: 1, end: 2 });
    });
});

suite('Timeline API core reveal', () => {
    test('delegates reveal to the injected reveal before disposal', async () => {
        const harness = createHarness();
        await harness.api.reveal();
        assert.strictEqual(harness.getRevealCalls(), 1);
    });
});

suite('Timeline API core disposal', () => {
    test('is idempotent and makes mutators, listeners, providers, and reveal inert', async () => {
        const harness = createHarness();
        const { api, handle } = harness;
        const originalData = api.getData();
        assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
        const originalSelection = api.getSelection();
        let dataEvents = 0;
        let selectionEvents = 0;
        let providerEvents = 0;
        api.onDidChangeData(() => {
            dataEvents += 1;
        });
        api.onDidChangeSelection(() => {
            selectionEvents += 1;
        });
        let canHandleCalls = 0;
        let provideDataCalls = 0;
        const provider = createProvider({
            canHandle: () => {
                canHandleCalls += 1;
                return true;
            },
            provideData: () => {
                provideDataCalls += 1;
                return { items: [{ start: 0, end: 1 }] };
            }
        });
        api.registerDataProvider(provider);
        api.onDidChangeDataProviders(() => {
            providerEvents += 1;
        });
        handle.dispose();
        handle.dispose();
        assert.strictEqual(dataEvents, 0);
        assert.strictEqual(selectionEvents, 0);
        assert.strictEqual(providerEvents, 0);

        const dataSubscription = api.onDidChangeData(() => {
            dataEvents += 1;
        });
        const selectionSubscription = api.onDidChangeSelection(() => {
            selectionEvents += 1;
        });
        const providerSubscription = api.onDidChangeDataProviders(() => {
            providerEvents += 1;
        });
        assert.doesNotThrow(() => {
            dataSubscription.dispose();
            selectionSubscription.dispose();
            providerSubscription.dispose();
        });

        api.setData(createData({ id: 'disposed-data' }));
        api.clearSelection();
        assert.strictEqual(api.setSelection({ start: 3, end: 4 }), false);
        assert.strictEqual(api.setSelection(null), false);
        assert.strictEqual(api.getData(), originalData);
        assert.deepStrictEqual(api.getSelection(), originalSelection);
        assert.strictEqual(dataEvents, 0);
        assert.strictEqual(selectionEvents, 0);
        assert.strictEqual(providerEvents, 0);

        throwsMessage(() => api.registerDataProvider(provider), 'Timeline API has been disposed.');
        assert.deepStrictEqual(api.getDataProviders(), []);
        assert.strictEqual(api.getData(), originalData);
        assert.deepStrictEqual(api.getSelection(), originalSelection);
        assert.deepStrictEqual(api.getSelectedItems().map((item) => item.id), ['a']);

        assert.deepStrictEqual(await api.showResources([uri('resource')]), { status: 'cancelled' });
        assert.strictEqual(canHandleCalls, 0);
        assert.strictEqual(provideDataCalls, 0);
        assert.deepStrictEqual(await api.showResources([]), { status: 'unhandled' });
        assert.deepStrictEqual(
            await api.showResources(['bad' as unknown as vscode.Uri]),
            { status: 'error', message: 'Invalid resources passed to showResources.' }
        );
        let revealError: unknown;
        try {
            await api.reveal();
        } catch (error) {
            revealError = error;
        }
        assert.strictEqual(revealError, undefined);
        assert.strictEqual(harness.getRevealCalls(), 0);
    });

    test('cancels and disposes in-flight not-yet-applied showResources sources', async () => {
        const harness = createHarness();
        const { api, handle } = harness;
        const deferredProvider = createDeferredProvider();
        api.registerDataProvider(deferredProvider.provider);
        const pending = api.showResources([uri('res')]);
        await deferredProvider.started;
        const source = harness.sources[0];
        assert.ok(source);
        assert.strictEqual(source.cancelCalls, 0);
        assert.strictEqual(source.disposeCalls, 0);
        handle.dispose();
        assert.strictEqual(source.cancelCalls, 1);
        assert.strictEqual(source.disposeCalls, 1);
        assert.strictEqual(source.token.isCancellationRequested, true);
        deferredProvider.deferred.resolve({ items: [{ start: 0, end: 1 }] });
        const result = await pending;
        assert.deepStrictEqual(result, { status: 'cancelled' });
        assert.strictEqual(source.disposeCalls, 1);
        assert.strictEqual(api.getData().id, 'trace-1');
    });
});
