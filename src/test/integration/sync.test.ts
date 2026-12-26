import * as assert from 'assert';
import * as vscode from 'vscode';
import type { TimelineApi } from '../../services/api.js';
import {
    MAIN_PADDING,
    approxRange,
    delay,
    dispatchPointer,
    getApi,
    getWebviewState,
    invoke,
    openTraceDocument,
    setFollowEditorSelection,
    timeToX,
    waitFor
} from '../testUtils/integrationHelpers.js';

suite('Timeline editor sync and interaction edge cases', () => {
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
        const editor = vscode.window.activeTextEditor;
        if (editor) {
            editor.selection = new vscode.Selection(0, 0, 0, 0);
        }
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

    test('refreshes selection data when edited text keeps the same lines and item count', async () => {
        const editor = await openTraceDocument([1, 3]);
        const documentUri = editor.document.uri.toString();
        await waitFor(
            () =>
                api.getData().sourceKind === 'selection' &&
                api.getData().sourceUri === documentUri &&
                api.getData().items.length === 3,
            5000,
            'initial selection data'
        );
        const originalId = api.getData().id;

        const lineIndex = 1;
        const line = editor.document.lineAt(lineIndex);
        const replacement = '650 ns - 700 ns [High Level] Renamed 5';
        const applied = await editor.edit((builder) => {
            builder.replace(
                new vscode.Range(lineIndex, 0, lineIndex, line.text.length),
                replacement
            );
        });
        assert.strictEqual(applied, true);

        await waitFor(
            () => {
                const data = api.getData();
                if (data.sourceKind !== 'selection' || data.items.length !== 3) {
                    return false;
                }
                return (
                    Math.abs(data.items[0].start - 650e-9) < 1e-12 &&
                    Math.abs(data.items[0].end - 700e-9) < 1e-12 &&
                    data.items[0].label === 'Renamed 5' &&
                    data.id !== originalId &&
                    data.items[0].sourceLine === 2
                );
            },
            5000,
            'refreshed selection data after edit'
        );
        assert.strictEqual(api.getData().items[0].label, 'Renamed 5');
        assert.strictEqual(api.getSelection(), null);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.dataId === api.getData().id && state.range === null;
            },
            3000,
            'webview reflects edited selection data'
        );
    });

    test('does not mutate the range when a resize handle is clicked without moving', async () => {
        const initial = await getWebviewState();
        const { width } = initial.canvasSizes.main;
        const viewport = initial.viewport;
        const xStart = timeToX(625e-9, viewport, width, MAIN_PADDING);
        const xEnd = timeToX(785e-9, viewport, width, MAIN_PADDING);
        await dispatchPointer('main', [
            { type: 'pointerdown', x: xStart, y: 40 },
            { type: 'pointermove', x: xEnd, y: 40 },
            { type: 'pointerup', x: xEnd, y: 40 }
        ]);
        await waitFor(async () => (await getWebviewState()).range !== null, 3000, 'drawn range');
        const before = await getWebviewState();
        approxRange(before.range, { start: 625e-9, end: 785e-9 });
        const hostBefore = api.getSelection();
        approxRange(hostBefore, { start: 625e-9, end: 785e-9 });

        const handleX = timeToX(785e-9, viewport, width, MAIN_PADDING);
        await dispatchPointer('main', [
            { type: 'pointerdown', x: handleX, y: 40 },
            { type: 'pointerup', x: handleX, y: 40 }
        ]);
        await delay(100);
        const afterClick = await getWebviewState();
        approxRange(afterClick.range, { start: 625e-9, end: 785e-9 });
        approxRange(api.getSelection(), { start: 625e-9, end: 785e-9 });
        assert.deepStrictEqual(afterClick.itemsInRange, ['sample-2']);

        await dispatchPointer('main', [
            { type: 'dblclick', x: handleX, y: 40 }
        ]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return Math.abs(state.viewport.start - 625e-9) < 1e-9;
            },
            3000,
            'zoomed by double-clicking the handle'
        );
        const afterZoom = await getWebviewState();
        approxRange(afterZoom.range, { start: 625e-9, end: 785e-9 });
        approxRange(afterZoom.viewport, { start: 625e-9, end: 785e-9 });
    });
});
