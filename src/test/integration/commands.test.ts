import * as assert from 'assert';
import * as vscode from 'vscode';
import type { TimelineApi } from '../../services/api.js';
import {
    approxRange,
    getApi,
    getSnapshot,
    getWebviewState,
    invoke,
    setFollowEditorSelection,
    span,
    waitFor
} from '../testUtils/integrationHelpers.js';

suite('Timeline commands and context menu state', () => {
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

    suiteTeardown(async () => {
        await setFollowEditorSelection(true);
        const editor = vscode.window.activeTextEditor;
        if (editor) {
            editor.selection = new vscode.Selection(0, 0, 0, 0);
        }
        await vscode.commands.executeCommand('vscodeTimeline.loadSampleTrace');
    });

    test('supports zoom commands, item zoom, and webview context flags', async () => {
        const initial = await getWebviewState();
        assert.strictEqual(initial.context.webviewSection, 'timeline');
        assert.strictEqual(initial.context.timelineHasSelection, false);
        assert.strictEqual(initial.context.timelineZoomed, false);
        const initialSpan = span(initial.viewport);

        await vscode.commands.executeCommand('vscodeTimeline.zoomIn');
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.context.timelineZoomed && span(state.viewport) < initialSpan - 1e-12;
            },
            3000,
            'zoom in command'
        );
        const zoomedIn = await getWebviewState();
        approxRange(zoomedIn.viewport, { start: 610e-9, end: 1090e-9 });
        assert.strictEqual(zoomedIn.context.timelineZoomed, true);
        await waitFor(
            async () => {
                const snapshot = await getSnapshot();
                return snapshot.viewport !== null && Math.abs(snapshot.viewport.start - 610e-9) < 1e-9;
            },
            3000,
            'host viewport synced after zoom in'
        );
        approxRange((await getSnapshot()).viewport, { start: 610e-9, end: 1090e-9 });

        await vscode.commands.executeCommand('vscodeTimeline.zoomOut');
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return (
                    !state.context.timelineZoomed &&
                    Math.abs(span(state.viewport) - initialSpan) < 1e-12
                );
            },
            3000,
            'zoom out command'
        );
        approxRange((await getWebviewState()).viewport, { start: 550e-9, end: 1150e-9 });

        await vscode.commands.executeCommand('vscodeTimeline.zoomToItem', { itemId: 'sample-3' });
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return (
                    Math.abs(state.viewport.start - 800e-9) < 1e-9 &&
                    Math.abs(state.viewport.end - 830e-9) < 1e-9
                );
            },
            3000,
            'zoom to item command'
        );
        const itemZoomed = await getWebviewState();
        approxRange(itemZoomed.viewport, { start: 800e-9, end: 830e-9 });
        assert.strictEqual(itemZoomed.context.timelineZoomed, true);

        const accepted = await invoke<boolean>('vscodeTimeline._test.setRange', {
            start: 800e-9,
            end: 830e-9
        });
        assert.strictEqual(accepted, true);
        await waitFor(
            async () => (await getWebviewState()).context.timelineHasSelection,
            3000,
            'context reports selection'
        );
        assert.strictEqual((await getWebviewState()).context.timelineHasSelection, true);

        await vscode.commands.executeCommand('vscodeTimeline.clearZoom');
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return (
                    Math.abs(state.viewport.start - 550e-9) < 1e-9 &&
                    Math.abs(state.viewport.end - 1150e-9) < 1e-9 &&
                    !state.context.timelineZoomed
                );
            },
            3000,
            'clear zoom command'
        );
        assert.strictEqual((await getWebviewState()).context.timelineHasSelection, true);

        await vscode.commands.executeCommand('vscodeTimeline.clearSelection');
        await waitFor(
            async () => !(await getWebviewState()).context.timelineHasSelection,
            3000,
            'context clears selection'
        );
    });
});
