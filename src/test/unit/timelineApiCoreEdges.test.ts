import * as assert from 'assert';
import type * as vscode from 'vscode';
import type { TimelineDataProvider } from '../../services/apiTypes.js';
import { createTimelineApiCore } from '../../services/timelineApiCore.js';
import type { CancellationSource } from '../../services/timelineApiCore.js';
import { TimelineController } from '../../timeline/timelineController.js';
import type { TimelineData } from '../../shared/timelineTypes.js';

interface FakeSource extends CancellationSource {
    cancelCalls: number;
    disposeCalls: number;
}

function createSource(): FakeSource {
    const tokenState = { isCancellationRequested: false };
    const source: FakeSource = {
        cancelCalls: 0,
        disposeCalls: 0,
        token: tokenState as unknown as vscode.CancellationToken,
        cancel(): void {
            source.cancelCalls += 1;
            tokenState.isCancellationRequested = true;
        },
        dispose(): void {
            source.disposeCalls += 1;
        }
    };
    return source;
}

function createData(id: string): TimelineData {
    return {
        id,
        title: id,
        sourceKind: 'api',
        domain: { start: 0, end: 10 },
        items: [{ id: `${id}-item`, label: 'Item', lane: 'Lane', start: 1, end: 2 }]
    };
}

function uri(value: string): vscode.Uri {
    return {
        toString(): string {
            return value;
        }
    } as unknown as vscode.Uri;
}

function createHarness() {
    const sources: FakeSource[] = [];
    const logs: string[] = [];
    const controller = new TimelineController({ initialData: createData('initial') });
    const handle = createTimelineApiCore({
        controller,
        createCancellationSource: () => {
            const source = createSource();
            sources.push(source);
            return source;
        },
        reveal: () => Promise.resolve(),
        log: (message: string) => {
            logs.push(message);
        }
    });
    return { api: handle.api, controller, sources, logs };
}

suite('Timeline API core normalization races', () => {
    test('superseding during contributed normalization prevents applying provider data', async () => {
        const harness = createHarness();
        const { api } = harness;
        let getterCalls = 0;
        const provider: TimelineDataProvider = {
            id: 'edge.provider',
            displayName: 'Edge Provider',
            canHandle: () => true,
            provideData: (): { items: { start: number; end: number }[] } => {
                return {
                    get items(): { start: number; end: number }[] {
                        getterCalls += 1;
                        api.setData(createData('superseded'));
                        return [{ start: 0, end: 1 }];
                    }
                };
            }
        };
        api.registerDataProvider(provider);
        const result = await api.showResources([uri('file:///track.gpx')], { reveal: false });
        assert.deepStrictEqual(result, { status: 'cancelled' });
        assert.strictEqual(getterCalls, 1);
        assert.strictEqual(api.getData().id, 'superseded');
        assert.deepStrictEqual(harness.logs, []);
        const source = harness.sources[0];
        assert.ok(source);
        assert.strictEqual(source.disposeCalls, 1);
    });

    test('superseding during malformed contributed data returns cancelled without logging', async () => {
        const harness = createHarness();
        const { api } = harness;
        const provider: TimelineDataProvider = {
            id: 'edge.bad',
            displayName: 'Edge Bad',
            canHandle: () => true,
            provideData: () => {
                return {
                    get items(): never {
                        api.setData(createData('superseded-bad'));
                        throw new Error('items failed');
                    }
                };
            }
        };
        api.registerDataProvider(provider);
        const result = await api.showResources([uri('file:///bad.gpx')], { reveal: false });
        assert.deepStrictEqual(result, { status: 'cancelled' });
        assert.strictEqual(api.getData().id, 'superseded-bad');
        assert.deepStrictEqual(harness.logs, []);
    });
});
