import * as assert from 'assert';
import * as vscode from 'vscode';
import type { TimelineApi } from '../../services/api.js';
import {
    OVERVIEW_PADDING,
    approxRange,
    dispatchPointer,
    getApi,
    getSnapshot,
    getWebviewState,
    invoke,
    setFollowEditorSelection,
    timeToX,
    waitFor
} from '../testUtils/integrationHelpers.js';

suite('Timeline overview zoom box', () => {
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

    test('zooms the main timeline to boxes drawn on the overview and syncs the host viewport', async () => {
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
            'overview box zoomed in webview'
        );

        const first = await getWebviewState();
        approxRange(first.range, { start: 800e-9, end: 830e-9 });
        approxRange(first.viewport, { start: 800e-9, end: 830e-9 });
        assert.deepStrictEqual(first.itemsInRange, ['sample-3']);
        await waitFor(
            async () => {
                const snapshot = await getSnapshot();
                return (
                    snapshot.viewport !== null &&
                    Math.abs(snapshot.viewport.start - 800e-9) < 1e-9 &&
                    Math.abs(snapshot.viewport.end - 830e-9) < 1e-9
                );
            },
            3000,
            'host viewport synced after overview draw'
        );

        const secondStart = timeToX(625e-9, domain, overview.width, OVERVIEW_PADDING);
        const secondEnd = timeToX(725e-9, domain, overview.width, OVERVIEW_PADDING);
        await dispatchPointer('overview', [
            { type: 'pointerdown', x: secondStart, y: 20 },
            { type: 'pointermove', x: secondEnd, y: 20 },
            { type: 'pointerup', x: secondEnd, y: 20 }
        ]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.range !== null && Math.abs(state.viewport.start - 625e-9) < 1e-9;
            },
            3000,
            'second overview box zoomed while already zoomed'
        );

        const second = await getWebviewState();
        approxRange(second.range, { start: 625e-9, end: 725e-9 });
        approxRange(second.viewport, { start: 625e-9, end: 725e-9 });
        assert.deepStrictEqual(second.itemsInRange, ['sample-2']);
    });

    test('zooms the main timeline continuously while drawing on the overview', async () => {
        const initial = await getWebviewState();
        const overview = initial.canvasSizes.overview;
        const domain = initial.viewport;
        const xStart = timeToX(600e-9, domain, overview.width, OVERVIEW_PADDING);
        const xMid = timeToX(650e-9, domain, overview.width, OVERVIEW_PADDING);
        const xEnd = timeToX(700e-9, domain, overview.width, OVERVIEW_PADDING);

        await dispatchPointer('overview', [
            { type: 'pointerdown', x: xStart, y: 20 },
            { type: 'pointermove', x: xMid, y: 20 }
        ]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return (
                    state.range !== null &&
                    Math.abs(state.range.start - 600e-9) < 1e-9 &&
                    Math.abs(state.range.end - 650e-9) < 1e-9 &&
                    Math.abs(state.viewport.start - 600e-9) < 1e-9 &&
                    Math.abs(state.viewport.end - 650e-9) < 1e-9
                );
            },
            3000,
            'live zoom during draw'
        );
        await waitFor(
            async () => {
                const snapshot = await getSnapshot();
                return (
                    snapshot.viewport !== null &&
                    Math.abs(snapshot.viewport.start - 600e-9) < 1e-9 &&
                    Math.abs(snapshot.viewport.end - 650e-9) < 1e-9
                );
            },
            3000,
            'host viewport follows live draw'
        );

        await dispatchPointer('overview', [
            { type: 'pointermove', x: xEnd, y: 20 },
            { type: 'pointerup', x: xEnd, y: 20 }
        ]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                const snapshot = await getSnapshot();
                return (
                    state.range !== null &&
                    Math.abs(state.range.end - 700e-9) < 1e-9 &&
                    Math.abs(state.viewport.end - 700e-9) < 1e-9 &&
                    snapshot.range !== null &&
                    Math.abs(snapshot.range.end - 700e-9) < 1e-9 &&
                    snapshot.viewport !== null &&
                    Math.abs(snapshot.viewport.end - 700e-9) < 1e-9
                );
            },
            3000,
            'final draw range and viewport'
        );
    });

    test('follows overview box slides and resizes live and restores on cancel', async () => {
        const initial = await getWebviewState();
        const overview = initial.canvasSizes.overview;
        const domain = initial.viewport;
        const boxStartX = timeToX(700e-9, domain, overview.width, OVERVIEW_PADDING);
        const boxEndX = timeToX(1000e-9, domain, overview.width, OVERVIEW_PADDING);
        await dispatchPointer('overview', [
            { type: 'pointerdown', x: boxStartX, y: 20 },
            { type: 'pointermove', x: boxEndX, y: 20 },
            { type: 'pointerup', x: boxEndX, y: 20 }
        ]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return state.range !== null && Math.abs(state.viewport.end - 1000e-9) < 1e-9;
            },
            3000,
            'initial overview box'
        );

        const slideStartX = timeToX(850e-9, domain, overview.width, OVERVIEW_PADDING);
        const slideEndX = timeToX(900e-9, domain, overview.width, OVERVIEW_PADDING);
        await dispatchPointer('overview', [
            { type: 'pointerdown', x: slideStartX, y: 20 },
            { type: 'pointermove', x: slideEndX, y: 20 }
        ]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return (
                    state.range !== null &&
                    Math.abs(state.range.start - 750e-9) < 1e-9 &&
                    Math.abs(state.range.end - 1050e-9) < 1e-9 &&
                    Math.abs(state.viewport.start - 750e-9) < 1e-9 &&
                    Math.abs(state.viewport.end - 1050e-9) < 1e-9
                );
            },
            3000,
            'live zoom during slide'
        );

        await dispatchPointer('overview', [{ type: 'pointercancel', x: slideEndX, y: 20 }]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return (
                    state.range !== null &&
                    Math.abs(state.range.start - 700e-9) < 1e-9 &&
                    Math.abs(state.range.end - 1000e-9) < 1e-9 &&
                    Math.abs(state.viewport.start - 700e-9) < 1e-9 &&
                    Math.abs(state.viewport.end - 1000e-9) < 1e-9
                );
            },
            3000,
            'slide cancel restores box and viewport'
        );

        const resizeStartX = timeToX(1000e-9, domain, overview.width, OVERVIEW_PADDING);
        const resizeEndX = timeToX(950e-9, domain, overview.width, OVERVIEW_PADDING);
        await dispatchPointer('overview', [
            { type: 'pointerdown', x: resizeStartX, y: 20 },
            { type: 'pointermove', x: resizeEndX, y: 20 }
        ]);
        await waitFor(
            async () => {
                const state = await getWebviewState();
                return (
                    state.range !== null &&
                    Math.abs(state.range.end - 950e-9) < 1e-9 &&
                    Math.abs(state.viewport.end - 950e-9) < 1e-9
                );
            },
            3000,
            'live zoom during resize'
        );
        await dispatchPointer('overview', [{ type: 'pointerup', x: resizeEndX, y: 20 }]);
        await waitFor(
            async () => {
                const snapshot = await getSnapshot();
                return (
                    snapshot.range !== null &&
                    Math.abs(snapshot.range.end - 950e-9) < 1e-9 &&
                    snapshot.viewport !== null &&
                    Math.abs(snapshot.viewport.end - 950e-9) < 1e-9
                );
            },
            3000,
            'resized overview box committed'
        );
    });
});
