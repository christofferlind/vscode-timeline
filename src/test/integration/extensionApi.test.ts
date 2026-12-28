import * as assert from 'assert';
import * as vscode from 'vscode';
import type { TimelineApi, TimelineSelectionEvent } from '../../services/api.js';
import type { TimelineData, TimelineItem, TimeRange } from '../../shared/timelineTypes.js';
import {
    approxRange,
    getApi,
    getWebviewState,
    invoke,
    openTraceDocument,
    setFollowEditorSelection,
    waitFor
} from '../testUtils/integrationHelpers.js';

interface ConsumerRecord {
    id: string;
    start: number;
    end: number;
}

const API_ITEMS: TimelineItem[] = [
    { id: 'api-a', label: 'Alpha', lane: 'Lane A', start: 1, end: 2 },
    { id: 'api-b', label: 'Beta', lane: 'Lane B', start: 2, end: 4 },
    { id: 'api-c', label: 'Gamma', lane: 'Lane C', start: 5, end: 6 }
];

function createApiSelectionData(id = 'api-selection', title = 'API Selection'): TimelineData {
    return {
        id,
        title,
        sourceKind: 'api',
        domain: { start: 1, end: 6 },
        items: API_ITEMS.map((item) => ({ ...item }))
    };
}

function createThrowingRange(): TimeRange {
    const range = { start: 1, end: 2 };
    Object.defineProperty(range, 'start', {
        enumerable: true,
        get() {
            throw new Error('start getter failed');
        }
    });
    return range as TimeRange;
}

function createThrowingData(): TimelineData {
    const data: Record<string, unknown> = { id: 'malformed', title: 'Malformed' };
    Object.defineProperty(data, 'items', {
        enumerable: true,
        get() {
            throw new Error('items getter failed');
        }
    });
    return data as unknown as TimelineData;
}

function clearActiveEditorSelection(): void {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
        editor.selection = new vscode.Selection(0, 0, 0, 0);
    }
}

suite('Timeline extension API service', () => {
    let api: TimelineApi;

    suiteSetup(async () => {
        api = await getApi();
        await setFollowEditorSelection(true);
        await vscode.commands.executeCommand('vscodeTimeline.focus');
        await waitFor(
            () => invoke<boolean>('vscodeTimeline._test.isWebviewReady'),
            15000,
            'timeline webview to become ready'
        );
    });

    setup(async () => {
        await setFollowEditorSelection(true);
        clearActiveEditorSelection();
        await vscode.commands.executeCommand('vscodeTimeline.loadSampleTrace');
        await waitFor(
            () => api.getData().sourceKind === 'sample' && api.getSelection() === null,
            5000,
            'sample trace reset'
        );
        await waitFor(
            async () => {
                const state = await getWebviewState(1000);
                return state.dataId === 'sample-trace' && state.range === null;
            },
            5000,
            'webview sample reset'
        );
    });

    teardown(async () => {
        const logs = await invoke<string[]>('vscodeTimeline._test.getWebviewLogs');
        assert.deepStrictEqual(logs, [], `webview output should stay clean: ${logs.join('\n')}`);
    });

    suiteTeardown(async () => {
        await setFollowEditorSelection(true);
        clearActiveEditorSelection();
        await vscode.commands.executeCommand('vscodeTimeline.loadSampleTrace');
    });

    test('exposes apiVersion 1 and the new API methods', () => {
        assert.strictEqual(api.apiVersion, 1);
        assert.strictEqual(typeof api.setSelection, 'function');
        assert.strictEqual(typeof api.registerDataProvider, 'function');
        assert.strictEqual(typeof api.getDataProviders, 'function');
        assert.strictEqual(typeof api.onDidChangeDataProviders, 'function');
        assert.strictEqual(typeof api.showResources, 'function');
    });

    test('setSelection clamps to the domain, emits, and updates every surface', async () => {
        const events: TimelineSelectionEvent[] = [];
        const subscription = api.onDidChangeSelection((event) => {
            events.push(event);
        });
        try {
            api.setData(createApiSelectionData());
            events.length = 0;

            assert.strictEqual(api.setSelection({ start: 0.5, end: 2.5 }), true);
            assert.strictEqual(events.length, 1);
            const event = events[0];
            approxRange(event.range, { start: 1, end: 2.5 });
            assert.deepStrictEqual(event.items.map((item) => item.id), ['api-a', 'api-b']);
            assert.strictEqual(event.source, 'api');
            assert.strictEqual(event.dataId, 'api-selection');
            assert.strictEqual(event.windowChanged, true);

            approxRange(api.getSelection(), { start: 1, end: 2.5 });
            assert.deepStrictEqual(
                api.getSelectedItems().map((item) => item.id),
                ['api-a', 'api-b']
            );

            await waitFor(
                async () => {
                    const state = await getWebviewState();
                    return (
                        state.dataId === 'api-selection' &&
                        state.range !== null &&
                        state.context.timelineHasSelection &&
                        state.itemsInRange.length === 2
                    );
                },
                3000,
                'webview selection state'
            );
            const state = await getWebviewState();
            approxRange(state.range, { start: 1, end: 2.5 });
            assert.deepStrictEqual(state.itemsInRange, ['api-a', 'api-b']);
            assert.strictEqual(state.context.timelineHasSelection, true);

            const statusText = await invoke<string>('vscodeTimeline._test.getStatusBarText');
            assert.ok(statusText.includes('2 of 3 points'), `status text was: ${statusText}`);
        } finally {
            subscription.dispose();
        }
    });

    test('API data with sourceUri and sourceLine marks editor lines and clears them', async () => {
        const events: TimelineSelectionEvent[] = [];
        const subscription = api.onDidChangeSelection((event) => {
            events.push(event);
        });
        const editor = await openTraceDocument(null);
        const uriString = editor.document.uri.toString();
        try {
            api.setData({
                id: 'api-markers',
                title: 'API Markers',
                sourceKind: 'api',
                items: [
                    {
                        id: 'marker-1',
                        label: 'Marker 1',
                        lane: 'Lane A',
                        start: 1,
                        end: 2,
                        sourceUri: uriString,
                        sourceLine: 2
                    },
                    {
                        id: 'marker-2',
                        label: 'Marker 2',
                        lane: 'Lane B',
                        start: 3,
                        end: 4,
                        sourceUri: uriString,
                        sourceLine: 4
                    },
                    { id: 'marker-3', label: 'Marker 3', lane: 'Lane C', start: 5, end: 6 }
                ]
            });
            events.length = 0;

            assert.strictEqual(api.setSelection({ start: 1, end: 4 }), true);
            await waitFor(
                async () => {
                    const lines = await invoke<number[]>('vscodeTimeline._test.getMarkedLines');
                    return lines.length === 2 && lines[0] === 2 && lines[1] === 4;
                },
                3000,
                'marked lines for selected API items'
            );
            assert.deepStrictEqual(await invoke<number[]>('vscodeTimeline._test.getMarkedLines'), [2, 4]);
            assert.deepStrictEqual(
                api.getSelectedItems().map((item) => item.id),
                ['marker-1', 'marker-2']
            );

            assert.strictEqual(api.setSelection(null), true);
            await waitFor(
                async () => (await invoke<number[]>('vscodeTimeline._test.getMarkedLines')).length === 0,
                3000,
                'marked lines cleared'
            );
            assert.strictEqual(api.getSelection(), null);
            assert.deepStrictEqual(api.getSelectedItems(), []);
            const cleared = events[events.length - 1];
            assert.strictEqual(cleared.source, 'clear');
            assert.strictEqual(cleared.range, null);
            assert.strictEqual(cleared.windowChanged, true);
            assert.strictEqual(cleared.dataId, 'api-markers');
        } finally {
            subscription.dispose();
            editor.selection = new vscode.Selection(0, 0, 0, 0);
        }
    });

    test('ignores invalid setSelection input while preserving the active range', () => {
        const events: TimelineSelectionEvent[] = [];
        const subscription = api.onDidChangeSelection((event) => {
            events.push(event);
        });
        try {
            api.setData(createApiSelectionData());
            assert.strictEqual(api.setSelection({ start: 2, end: 4 }), true);
            events.length = 0;

            const invalidInputs: Array<{ label: string; range: unknown }> = [
                { label: 'NaN', range: { start: Number.NaN, end: 2 } },
                { label: 'Infinity', range: { start: 1, end: Number.POSITIVE_INFINITY } },
                { label: 'equal endpoints', range: { start: 2, end: 2 } },
                { label: 'reversed range', range: { start: 4, end: 2 } },
                { label: 'out of domain after', range: { start: 10, end: 12 } },
                { label: 'out of domain before', range: { start: -5, end: 0 } },
                { label: 'undefined', range: undefined },
                { label: 'non-object', range: 42 },
                { label: 'throwing getter', range: createThrowingRange() }
            ];

            for (const input of invalidInputs) {
                const accepted = api.setSelection(input.range as TimeRange | null);
                assert.strictEqual(accepted, false, `${input.label} should be rejected`);
                assert.strictEqual(events.length, 0, `${input.label} should not emit an event`);
                approxRange(api.getSelection(), { start: 2, end: 4 });
            }

            assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
            assert.strictEqual(events.length, 1);
            approxRange(events[0].range, { start: 1, end: 2 });
        } finally {
            subscription.dispose();
        }
    });

    test('setSelection(null) matches clearSelection and repeated ranges do not emit', () => {
        const events: TimelineSelectionEvent[] = [];
        const subscription = api.onDidChangeSelection((event) => {
            events.push(event);
        });
        try {
            api.setData(createApiSelectionData());
            events.length = 0;

            assert.strictEqual(api.setSelection({ start: 2, end: 4 }), true);
            assert.strictEqual(events.length, 1);

            assert.strictEqual(api.setSelection({ start: 2, end: 4 }), true);
            assert.strictEqual(events.length, 1, 'equal range should not emit');

            assert.strictEqual(api.setSelection(null), true);
            assert.strictEqual(events.length, 2);
            const setSelectionClear = events[1];
            assert.strictEqual(setSelectionClear.source, 'clear');
            assert.strictEqual(setSelectionClear.range, null);
            assert.deepStrictEqual(setSelectionClear.items, []);
            assert.strictEqual(setSelectionClear.windowChanged, true);

            assert.strictEqual(api.setSelection(null), true);
            assert.strictEqual(events.length, 2, 'idempotent clear should not emit');

            assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
            events.length = 0;
            api.clearSelection();
            assert.strictEqual(events.length, 1);
            const clearSelectionEvent = events[0];
            assert.strictEqual(events[0].source, 'clear');
            assert.strictEqual(clearSelectionEvent.windowChanged, true);
            api.clearSelection();
            assert.strictEqual(events.length, 1, 'clearSelection on null should not emit');

            assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
            events.length = 0;
            assert.strictEqual(api.setSelection(null), true);
            assert.strictEqual(events.length, 1);
            assert.deepStrictEqual(events[0], clearSelectionEvent);
        } finally {
            subscription.dispose();
        }
    });

    test('emits enriched event fields for data changes, host loads, and malformed input', async () => {
        const events: TimelineSelectionEvent[] = [];
        const dataEvents: TimelineData[] = [];
        const selectionSubscription = api.onDidChangeSelection((event) => {
            events.push(event);
        });
        const dataSubscription = api.onDidChangeData((data) => {
            dataEvents.push(data);
        });
        try {
            api.setData(createApiSelectionData());
            assert.strictEqual(events.length, 1);
            assert.strictEqual(events[0].source, 'api');
            assert.strictEqual(events[0].range, null);
            assert.deepStrictEqual(events[0].items, []);
            assert.strictEqual(events[0].dataId, 'api-selection');
            assert.strictEqual(events[0].windowChanged, false);

            assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
            assert.strictEqual(events.length, 2);
            assert.strictEqual(events[1].source, 'api');
            assert.strictEqual(events[1].windowChanged, true);

            api.setData(createApiSelectionData('api-second', 'API Second'));
            assert.strictEqual(events.length, 3);
            assert.strictEqual(events[2].source, 'api');
            assert.strictEqual(events[2].range, null);
            assert.deepStrictEqual(events[2].items, []);
            assert.strictEqual(events[2].dataId, 'api-second');
            assert.strictEqual(events[2].windowChanged, true);

            assert.strictEqual(api.setSelection({ start: 1, end: 2 }), true);
            events.length = 0;
            await vscode.commands.executeCommand('vscodeTimeline.loadSampleTrace');
            assert.strictEqual(events.length, 1);
            assert.strictEqual(events[0].source, 'host');
            assert.strictEqual(events[0].range, null);
            assert.deepStrictEqual(events[0].items, []);
            assert.strictEqual(events[0].dataId, 'sample-trace');
            assert.strictEqual(events[0].windowChanged, true);

            events.length = 0;
            await vscode.commands.executeCommand('vscodeTimeline.clearData');
            assert.strictEqual(events.length, 1);
            assert.strictEqual(events[0].source, 'host');
            assert.strictEqual(events[0].dataId, 'empty-timeline');
            assert.strictEqual(events[0].windowChanged, false);

            api.setData({
                id: 'api-forced',
                title: 'Forced',
                sourceKind: 'provider',
                provider: { id: 'spoof', displayName: 'Spoof' },
                items: [{ id: 'forced-1', label: 'Forced 1', lane: 'Lane', start: 1, end: 2 }]
            });
            const forced = api.getData();
            assert.strictEqual(forced.sourceKind, 'api');
            assert.strictEqual(forced.provider, undefined);
            assert.strictEqual(dataEvents[dataEvents.length - 1].sourceKind, 'api');
            assert.strictEqual(dataEvents[dataEvents.length - 1].provider, undefined);

            const eventCount = events.length;
            const dataEventCount = dataEvents.length;
            const dataBefore = api.getData();
            const selectionBefore = api.getSelection();
            api.setData(createThrowingData());
            api.setData(undefined as unknown as TimelineData);
            assert.strictEqual(api.getData(), dataBefore);
            assert.strictEqual(api.getSelection(), selectionBefore);
            assert.strictEqual(events.length, eventCount);
            assert.strictEqual(dataEvents.length, dataEventCount);
        } finally {
            selectionSubscription.dispose();
            dataSubscription.dispose();
        }
    });

    test('supports consumer-style filtering on windowChanged and resets when range clears', () => {
        const records: ConsumerRecord[] = [
            { id: 'record-1', start: 0, end: 1.5 },
            { id: 'record-2', start: 2, end: 3 },
            { id: 'record-3', start: 5, end: 7 }
        ];
        const data = {
            id: 'consumer-data',
            title: 'Consumer Data',
            sourceKind: 'api' as const,
            domain: { start: 0, end: 7 },
            items: records.map((record) => ({
                id: record.id,
                label: record.id,
                lane: 'Lane',
                start: record.start,
                end: record.end
            }))
        };
        let rendered: string[] = [];
        let windowRenders = 0;
        const renderWindow = (range: TimeRange | null): void => {
            windowRenders += 1;
            if (range === null) {
                rendered = records.map((record) => record.id);
                return;
            }
            rendered = records
                .filter((record) => record.end >= range.start && record.start <= range.end)
                .map((record) => record.id);
        };
        const subscription = api.onDidChangeSelection(({ range, windowChanged }) => {
            if (windowChanged) {
                renderWindow(range);
            }
        });
        try {
            api.setData(data);
            renderWindow(api.getSelection());
            assert.deepStrictEqual(rendered, ['record-1', 'record-2', 'record-3']);
            assert.strictEqual(windowRenders, 1);

            assert.strictEqual(api.setSelection({ start: 1.5, end: 3 }), true);
            assert.deepStrictEqual(rendered, ['record-1', 'record-2']);
            assert.strictEqual(windowRenders, 2);

            api.setData({ ...data, id: 'consumer-data-2' });
            assert.deepStrictEqual(rendered, ['record-1', 'record-2', 'record-3']);
            assert.strictEqual(windowRenders, 3);

            api.setData({ ...data, id: 'consumer-data-3' });
            assert.strictEqual(windowRenders, 3, 'data-only change should not re-filter');

            assert.strictEqual(api.setSelection({ start: 5.5, end: 6 }), true);
            assert.deepStrictEqual(rendered, ['record-3']);
            assert.strictEqual(windowRenders, 4);

            api.clearSelection();
            assert.deepStrictEqual(rendered, ['record-1', 'record-2', 'record-3']);
            assert.strictEqual(windowRenders, 5);
        } finally {
            subscription.dispose();
        }
    });
});
