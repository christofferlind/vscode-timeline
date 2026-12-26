import * as assert from 'assert';
import * as vscode from 'vscode';
import type { TimelineApi, TimelineSelectionEvent } from '../../services/api.js';
import type { TimelineData } from '../../shared/timelineTypes.js';
import {
    MAIN_PADDING,
    OVERVIEW_PADDING,
    approxRange,
    delay,
    dispatchPointer,
    getApi,
    getSnapshot,
    getWebviewState,
    invoke,
    openTraceDocument,
    selectLines,
    setFollowEditorSelection,
    span,
    timeToX,
    waitFor
} from '../testUtils/integrationHelpers.js';

suite('Timeline extension integration', () => {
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
        await vscode.commands.executeCommand('vscodeTimeline.loadSampleTrace');
        const editor = vscode.window.activeTextEditor;
        if (editor) {
            editor.selection = new vscode.Selection(0, 0, 0, 0);
        }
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
        const editor = vscode.window.activeTextEditor;
        if (editor) {
            editor.selection = new vscode.Selection(0, 0, 0, 0);
        }
        await vscode.commands.executeCommand('vscodeTimeline.loadSampleTrace');
    });

    test('exposes the API and shows the loaded sample trace', async () => {
        assert.strictEqual(typeof api.setData, 'function');
        assert.strictEqual(typeof api.getData, 'function');
        assert.strictEqual(typeof api.onDidChangeSelection, 'function');

        const data = api.getData();
        assert.strictEqual(data.sourceKind, 'sample');
        assert.strictEqual(data.title, 'Sample Trace');
        assert.strictEqual(data.items.length, 16);
        assert.strictEqual(api.getSelection(), null);
        assert.deepStrictEqual(api.getSelectedItems(), []);

        const statusText = await invoke<string>('vscodeTimeline._test.getStatusBarText');
        assert.strictEqual(statusText, '$(symbol-event) Timeline: 16 points');

        const snapshot = await getSnapshot();
        assert.strictEqual(snapshot.viewport, null);
        assert.strictEqual(snapshot.notice, null);
    });

    test('hydrates the webview in the bottom panel with the sample domain', async () => {
        const state = await getWebviewState();
        assert.strictEqual(state.dataId, 'sample-trace');
        assert.strictEqual(state.range, null);
        assert.deepStrictEqual(state.itemsInRange, []);
        assert.ok(state.viewport.start === 550e-9 && state.viewport.end === 1600e-9);
        assert.ok(state.canvasSizes.main.width > 40, 'main canvas should have a usable width');
        assert.ok(state.canvasSizes.main.height > 40, 'main canvas should have a usable height');
        assert.ok(state.canvasSizes.overview.width > 40, 'overview canvas should have a usable width');
        assert.ok(state.canvasSizes.overview.height > 10, 'overview canvas should have a usable height');
    });

    test('draws a range on the main timeline, slides it, zooms, and resets', async () => {
        const initial = await getWebviewState();
        const { width } = initial.canvasSizes.main;
        const viewport = initial.viewport;
        const xStart = timeToX(625e-9, viewport, width, MAIN_PADDING);
        const xEnd = timeToX(785e-9, viewport, width, MAIN_PADDING);

        await dispatchPointer('main', [
            { type: 'pointerdown', x: xStart, y: 40 },
            { type: 'pointermove', x: (xStart + xEnd) / 2, y: 40 },
            { type: 'pointermove', x: xEnd, y: 40 },
            { type: 'pointerup', x: xEnd, y: 40 }
        ]);
        await waitFor(async () => (await getWebviewState()).range !== null, 3000, 'drawn range');

        const drawn = await getWebviewState();
        approxRange(drawn.range, { start: 625e-9, end: 785e-9 });
        assert.deepStrictEqual(drawn.itemsInRange, ['sample-2']);
        approxRange(api.getSelection(), { start: 625e-9, end: 785e-9 });
        assert.deepStrictEqual(
            api.getSelectedItems().map((item) => item.label),
            ['Item 5']
        );
        const drawnStatus = await invoke<string>('vscodeTimeline._test.getStatusBarText');
        assert.ok(drawnStatus.includes('1 of 16 points'), `status text was: ${drawnStatus}`);
        assert.deepStrictEqual(await invoke<number[]>('vscodeTimeline._test.getMarkedLines'), []);

        const centerX = timeToX(705e-9, viewport, width, MAIN_PADDING);
        const slideDeltaX = timeToX(755e-9, viewport, width, MAIN_PADDING) - centerX;
        await dispatchPointer('main', [
            { type: 'pointerdown', x: centerX, y: 40 },
            { type: 'pointermove', x: centerX + slideDeltaX / 2, y: 40 },
            { type: 'pointermove', x: centerX + slideDeltaX, y: 40 },
            { type: 'pointerup', x: centerX + slideDeltaX, y: 40 }
        ]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.range !== null && Math.abs(state.range.start - 675e-9) < 1e-9;
            },
            3000,
            'slid range'
        );

        const slid = await getWebviewState();
        approxRange(slid.range, { start: 675e-9, end: 835e-9 });
        assert.deepStrictEqual(slid.itemsInRange, ['sample-2', 'sample-3']);
        assert.deepStrictEqual(
            api.getSelectedItems().map((item) => item.label),
            ['Item 5', 'Item 2']
        );
        const slidStatus = await invoke<string>('vscodeTimeline._test.getStatusBarText');
        assert.ok(slidStatus.includes('2 of 16 points'), `status text was: ${slidStatus}`);

        const slidCenterX = timeToX(755e-9, viewport, width, MAIN_PADDING);
        await dispatchPointer('main', [
            { type: 'dblclick', x: slidCenterX, y: 40 }
        ]);
        await waitFor(
            async () => {
                const snapshot = await getSnapshot();
                return snapshot.viewport !== null && Math.abs(snapshot.viewport.start - 675e-9) < 1e-9;
            },
            3000,
            'viewport zoomed to selection'
        );

        const zoomedSnapshot = await getSnapshot();
        approxRange(zoomedSnapshot.viewport, { start: 675e-9, end: 835e-9 });
        const zoomed = await getWebviewState();
        approxRange(zoomed.viewport, { start: 675e-9, end: 835e-9 });
        assert.deepStrictEqual(zoomed.itemsInRange, ['sample-2', 'sample-3']);

        const zoomedCenterX = timeToX(755e-9, zoomed.viewport, width, MAIN_PADDING);
        await dispatchPointer('main', [
            { type: 'wheel', x: zoomedCenterX, y: 40, deltaY: -120 }
        ]);
        const expectedSpan = span(zoomed.viewport) * Math.exp(-120 * 0.0015);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return span(state.viewport) < span(zoomed.viewport) - 1e-10;
            },
            3000,
            'wheel zoom'
        );

        const wheeled = await getWebviewState();
        assert.ok(
            Math.abs(span(wheeled.viewport) - expectedSpan) <= 1e-9,
            `wheel zoom span ${span(wheeled.viewport)} should be ~${expectedSpan}`
        );
        await waitFor(
            async () => {
                const snapshot = await getSnapshot();
                return snapshot.viewport !== null && Math.abs(span(snapshot.viewport) - expectedSpan) <= 1e-9;
            },
            3000,
            'host viewport synced after wheel zoom'
        );

        await vscode.commands.executeCommand('vscodeTimeline.loadSampleTrace');
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.dataId === 'sample-trace' && state.range === null;
            },
            3000,
            'sample reset after zoom'
        );
        const resetState = await getWebviewState();
        assert.ok(resetState.viewport.start === 550e-9 && resetState.viewport.end === 1600e-9);
        assert.strictEqual((await getSnapshot()).viewport, null);
    });

    test('draws on the overview, resizes handles, and clears with a click', async () => {
        const initial = await getWebviewState();
        const overview = initial.canvasSizes.overview;
        const domain = initial.viewport;
        const xStart = timeToX(800e-9, domain, overview.width, OVERVIEW_PADDING);
        const xEnd = timeToX(830e-9, domain, overview.width, OVERVIEW_PADDING);

        await dispatchPointer('overview', [
            { type: 'pointerdown', x: xStart, y: 20 },
            { type: 'pointermove', x: xEnd, y: 20 },
            { type: 'pointerup', x: xEnd, y: 20 }
        ]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.range !== null && Math.abs(state.viewport.start - 800e-9) < 1e-9;
            },
            3000,
            'overview range and zoomed viewport'
        );

        const drawn = await getWebviewState();
        approxRange(drawn.range, { start: 800e-9, end: 830e-9 });
        approxRange(drawn.viewport, { start: 800e-9, end: 830e-9 });
        assert.deepStrictEqual(drawn.itemsInRange, ['sample-3']);

        const main = drawn.canvasSizes.main;
        const handleX = timeToX(830e-9, drawn.viewport, main.width, MAIN_PADDING);
        const resizedX = timeToX(820e-9, drawn.viewport, main.width, MAIN_PADDING);
        await dispatchPointer('main', [
            { type: 'pointerdown', x: handleX, y: 40 },
            { type: 'pointermove', x: resizedX, y: 40 },
            { type: 'pointerup', x: resizedX, y: 40 }
        ]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.range !== null && Math.abs(state.range.end - 820e-9) < 1e-9;
            },
            3000,
            'resized range'
        );
        approxRange((await getWebviewState()).range, { start: 800e-9, end: 820e-9 });

        const emptyX = timeToX(825e-9, drawn.viewport, main.width, MAIN_PADDING);
        await dispatchPointer('main', [
            { type: 'pointerdown', x: emptyX, y: 40 },
            { type: 'pointerup', x: emptyX, y: 40 }
        ]);
        await waitFor(async () => (await getWebviewState()).range === null, 3000, 'cleared by click');

        assert.strictEqual(api.getSelection(), null);
        assert.deepStrictEqual(api.getSelectedItems(), []);
        const statusText = await invoke<string>('vscodeTimeline._test.getStatusBarText');
        assert.strictEqual(statusText, '$(symbol-event) Timeline: 16 points');
    });

    test('shows active editor selection data and marks points in range across views', async () => {
        const editor = await openTraceDocument([1, 3]);
        const documentUri = editor.document.uri.toString();
        await waitFor(
            () =>
                api.getData().sourceKind === 'selection' &&
                api.getData().sourceUri === documentUri &&
                api.getData().items.length === 3 &&
                api.getData().title.startsWith('Selection: '),
            5000,
            'selection data from editor'
        );

        const selectionData = api.getData();
        assert.deepStrictEqual(
            selectionData.items.map((item) => item.label),
            ['Item 5', 'Item 2', 'Point 3']
        );
        assert.deepStrictEqual(
            selectionData.items.map((item) => item.lane),
            ['High Level', 'Low Level', 'Low Level']
        );
        assert.deepStrictEqual(
            selectionData.items.map((item) => item.sourceLine),
            [2, 3, 4]
        );
        approxRange(
            { start: selectionData.items[0].start, end: selectionData.items[0].end },
            { start: 600e-9, end: 720e-9 },
            1e-15
        );
        approxRange(
            { start: selectionData.items[2].start, end: selectionData.items[2].end },
            { start: 900e-9, end: 900e-9 },
            1e-15
        );

        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.dataId === selectionData.id && state.notice === null && state.range === null;
            },
            3000,
            'webview selection data'
        );
        assert.strictEqual(
            await invoke<string>('vscodeTimeline._test.getStatusBarText'),
            '$(symbol-event) Timeline: 3 points'
        );

        const accepted = await invoke<boolean>('vscodeTimeline._test.setRange', {
            start: 600e-9,
            end: 730e-9
        });
        assert.strictEqual(accepted, true);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.range !== null && state.itemsInRange.length === 1;
            },
            3000,
            'range applied in webview'
        );

        const firstState = await getWebviewState();
        approxRange(firstState.range, { start: 600e-9, end: 730e-9 });
        assert.deepStrictEqual(firstState.itemsInRange, [selectionData.items[0].id]);
        assert.deepStrictEqual(
            api.getSelectedItems().map((item) => item.label),
            ['Item 5']
        );
        assert.deepStrictEqual(await invoke<number[]>('vscodeTimeline._test.getMarkedLines'), [2]);
        const firstStatus = await invoke<string>('vscodeTimeline._test.getStatusBarText');
        assert.ok(firstStatus.includes('1 of 3 points'), `status text was: ${firstStatus}`);
        assert.ok(firstStatus.includes('600.0 ns'), `status text was: ${firstStatus}`);

        const acceptedSecond = await invoke<boolean>('vscodeTimeline._test.setRange', {
            start: 760e-9,
            end: 905e-9
        });
        assert.strictEqual(acceptedSecond, true);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.range !== null && state.itemsInRange.length === 2;
            },
            3000,
            'second range applied in webview'
        );
        const secondState = await getWebviewState();
        assert.deepStrictEqual(
            secondState.itemsInRange,
            [selectionData.items[1].id, selectionData.items[2].id]
        );
        assert.deepStrictEqual(
            api.getSelectedItems().map((item) => item.label),
            ['Item 2', 'Point 3']
        );
        assert.deepStrictEqual(await invoke<number[]>('vscodeTimeline._test.getMarkedLines'), [3, 4]);
        const secondStatus = await invoke<string>('vscodeTimeline._test.getStatusBarText');
        assert.ok(secondStatus.includes('2 of 3 points'), `status text was: ${secondStatus}`);

        await vscode.commands.executeCommand('vscodeTimeline.clearSelection');
        await waitFor(async () => (await getWebviewState()).range === null, 3000, 'range cleared in webview');
        assert.strictEqual(api.getSelection(), null);
        assert.deepStrictEqual(await invoke<number[]>('vscodeTimeline._test.getMarkedLines'), []);
        assert.strictEqual(
            await invoke<string>('vscodeTimeline._test.getStatusBarText'),
            '$(symbol-event) Timeline: 3 points'
        );

        await selectLines(editor, 5, 5);
        await waitFor(
            async () => {
                const snapshot = await getSnapshot();
                return (
                    snapshot.data.sourceKind === 'empty' &&
                    snapshot.data.items.length === 0 &&
                    snapshot.notice !== null &&
                    snapshot.notice.includes('No timestamped rows')
                );
            },
            5000,
            'fallback notice for plain text selection'
        );
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return (
                    state.dataId === 'empty-timeline' &&
                    state.notice !== null &&
                    state.itemsInRange.length === 0
                );
            },
            3000,
            'webview fallback notice'
        );
        assert.strictEqual(
            await invoke<string>('vscodeTimeline._test.getStatusBarText'),
            '$(symbol-event) Timeline: 0 points'
        );

        editor.selection = new vscode.Selection(0, 0, 0, 0);
        await waitFor(
            async () => {
                const snapshot = await getSnapshot();
                const state = await getWebviewState();
                return snapshot.notice === null && state.notice === null;
            },
            3000,
            'notice cleared on empty selection'
        );
        assert.strictEqual(api.getData().sourceKind, 'empty');
    });

    test('follows the followEditorSelection configuration across all surfaces', async () => {
        const editor = await openTraceDocument([1, 3]);
        await waitFor(
            () => api.getData().sourceKind === 'selection' && api.getData().items.length === 3,
            5000,
            'selection data before config change'
        );

        await setFollowEditorSelection(false);
        await waitFor(
            () => api.getData().sourceKind === 'empty' && api.getData().items.length === 0,
            5000,
            'fallback after disabling follow setting'
        );
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.dataId === 'empty-timeline' && state.notice === null && state.range === null;
            },
            3000,
            'webview fallback after disabling follow setting'
        );
        assert.strictEqual(
            await invoke<string>('vscodeTimeline._test.getStatusBarText'),
            '$(symbol-event) Timeline: 0 points'
        );

        await selectLines(editor, 2, 2);
        await delay(200);
        assert.strictEqual(api.getData().sourceKind, 'empty');
        assert.strictEqual(api.getData().items.length, 0);

        await setFollowEditorSelection(true);
        await waitFor(
            () => {
                const data = api.getData();
                return (
                    data.sourceKind === 'selection' &&
                    data.items.length === 1 &&
                    data.items[0].label === 'Item 2' &&
                    data.items[0].sourceLine === 3
                );
            },
            5000,
            'selection parsed immediately after enabling follow setting'
        );
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.dataId === api.getData().id && state.range === null && state.notice === null;
            },
            3000,
            'webview selection data after enabling follow setting'
        );
        assert.strictEqual(
            await invoke<string>('vscodeTimeline._test.getStatusBarText'),
            '$(symbol-event) Timeline: 1 point'
        );
    });

    test('extension API setData, events, range selection and clearSelection drive the UI', async () => {
        const dataEvents: TimelineData[] = [];
        const selectionEvents: TimelineSelectionEvent[] = [];
        const dataSubscription = api.onDidChangeData((data) => {
            dataEvents.push(data);
        });
        const selectionSubscription = api.onDidChangeSelection((selection) => {
            selectionEvents.push(selection);
        });

        try {
            api.setData({
                id: 'api-data',
                title: 'API Trace',
                sourceKind: 'sample',
                items: [
                    { id: 'api-1', label: 'Alpha', lane: 'Lane A', start: 1e-6, end: 2e-6 },
                    {
                        id: 'api-2',
                        label: 'Beta',
                        lane: 'Lane B',
                        start: 3e-6,
                        end: 4e-6,
                        color: '#3fa85f'
                    }
                ]
            });

            await waitFor(() => dataEvents.length >= 1, 3000, 'data change event');
            const data = api.getData();
            assert.strictEqual(data.id, 'api-data');
            assert.strictEqual(data.title, 'API Trace');
            assert.strictEqual(data.sourceKind, 'api');
            assert.strictEqual(data.items.length, 2);
            assert.strictEqual(dataEvents[0].sourceKind, 'api');
            assert.strictEqual(
                await invoke<string>('vscodeTimeline._test.getStatusBarText'),
                '$(symbol-event) Timeline: 2 points'
            );

            await waitFor(
                async () => {
                    const state = await getWebviewState();
                    return (
                        state.dataId === 'api-data' &&
                        state.range === null &&
                        state.viewport.start === 1e-6 &&
                        state.viewport.end === 4e-6
                    );
                },
                3000,
                'webview API data'
            );

            const accepted = await invoke<boolean>('vscodeTimeline._test.setRange', {
                start: 1.5e-6,
                end: 3.5e-6
            });
            assert.strictEqual(accepted, true);
            await waitFor(() => api.getSelection() !== null, 3000, 'API data range selection');
            assert.deepStrictEqual(
                api.getSelectedItems().map((item) => item.id),
                ['api-1', 'api-2']
            );
            assert.ok(selectionEvents.length >= 1);
            const lastSelection = selectionEvents[selectionEvents.length - 1];
            assert.strictEqual(lastSelection.source, 'host');
            assert.deepStrictEqual(
                lastSelection.items.map((item) => item.id),
                ['api-1', 'api-2']
            );
            await waitFor(
                async () => {
                    const state = await getWebviewState();
                    return state.range !== null && state.itemsInRange.length === 2;
                },
                3000,
                'webview marks API selection'
            );
            const rangeState = await getWebviewState();
            assert.deepStrictEqual(rangeState.itemsInRange, ['api-1', 'api-2']);
            assert.deepStrictEqual(await invoke<number[]>('vscodeTimeline._test.getMarkedLines'), []);
            const rangeStatus = await invoke<string>('vscodeTimeline._test.getStatusBarText');
            assert.ok(rangeStatus.includes('2 of 2 points'), `status text was: ${rangeStatus}`);

            api.clearSelection();
            await waitFor(
                () => selectionEvents.length >= 2 && selectionEvents[selectionEvents.length - 1].range === null,
                3000,
                'clearSelection event'
            );
            const clearedEvent = selectionEvents[selectionEvents.length - 1];
            assert.strictEqual(clearedEvent.source, 'clear');
            assert.deepStrictEqual(clearedEvent.items, []);
            assert.strictEqual(api.getSelection(), null);
            await waitFor(async () => (await getWebviewState()).range === null, 3000, 'webview cleared API range');
            assert.strictEqual(
                await invoke<string>('vscodeTimeline._test.getStatusBarText'),
                '$(symbol-event) Timeline: 2 points'
            );
        } finally {
            dataSubscription.dispose();
            selectionSubscription.dispose();
            await vscode.commands.executeCommand('vscodeTimeline.loadSampleTrace');
        }
    });
});
