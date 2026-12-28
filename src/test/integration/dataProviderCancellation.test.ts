import * as assert from 'assert';
import * as vscode from 'vscode';
import type {
    ContributedTimelineData,
    TimelineApi,
    TimelineDataProvider
} from '../../services/api.js';
import {
    getApi,
    getWebviewState,
    invoke,
    openTraceDocument,
    setFollowEditorSelection,
    waitFor
} from '../testUtils/integrationHelpers.js';

interface Deferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
}

interface PendingProviderCall {
    resources: string[];
    token: vscode.CancellationToken;
    deferred: Deferred<ContributedTimelineData>;
}

interface QueueProvider {
    provider: TimelineDataProvider;
    pending: PendingProviderCall[];
}

function createDeferred<T>(): Deferred<T> {
    let resolveFn: (value: T) => void = () => {};
    const promise = new Promise<T>((resolve) => {
        resolveFn = resolve;
    });
    return { promise, resolve: resolveFn };
}

function gpxUri(name: string): vscode.Uri {
    return vscode.Uri.file(`/workspace/${name}`);
}

function createQueueProvider(id: string): QueueProvider {
    const pending: PendingProviderCall[] = [];
    const provider: TimelineDataProvider = {
        id,
        displayName: id,
        canHandle: () => true,
        provideData(resources, context) {
            const deferred = createDeferred<ContributedTimelineData>();
            pending.push({
                resources: resources.map((uri) => uri.toString()),
                token: context.cancellationToken,
                deferred
            });
            return deferred.promise;
        }
    };
    return { provider, pending };
}

function clearActiveEditorSelection(): void {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
        editor.selection = new vscode.Selection(0, 0, 0, 0);
    }
}

suite('Timeline data provider cancellation and concurrency', () => {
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
        await setFollowEditorSelection(false);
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

    test('a newer valid call cancels the first token and keeps the newer result', async () => {
        const queue = createQueueProvider('test.queue');
        const registration = api.registerDataProvider(queue.provider);
        const dataTitles: string[] = [];
        const subscription = api.onDidChangeData((data) => {
            dataTitles.push(data.title);
        });
        try {
            const first = api.showResources([gpxUri('first.gpx')], { reveal: false });
            await waitFor(() => queue.pending.length === 1, 3000, 'first provider call pending');
            const firstToken = queue.pending[0].token;
            assert.strictEqual(firstToken.isCancellationRequested, false);

            const second = api.showResources([gpxUri('second.gpx')], { reveal: false });
            await waitFor(() => queue.pending.length === 2, 3000, 'second provider call pending');
            assert.strictEqual(firstToken.isCancellationRequested, true);
            assert.strictEqual(queue.pending[1].token.isCancellationRequested, false);

            queue.pending[1].deferred.resolve({
                title: 'Second Data',
                items: [{ id: 'second-1', label: 'Second', lane: 'Lane', start: 2, end: 3 }]
            });
            const secondResult = await second;
            if (secondResult.status !== 'shown') {
                assert.fail(`expected shown, got ${secondResult.status}`);
            }
            const secondData = secondResult.data;
            assert.strictEqual(secondData.title, 'Second Data');
            assert.strictEqual(api.getData(), secondData);

            queue.pending[0].deferred.resolve({
                title: 'First Data',
                items: [{ id: 'first-1', label: 'First', lane: 'Lane', start: 1, end: 2 }]
            });
            const firstResult = await first;
            assert.deepStrictEqual(firstResult, { status: 'cancelled' });
            assert.strictEqual(api.getData(), secondData);
            assert.strictEqual(api.getData().title, 'Second Data');
            assert.ok(dataTitles.includes('Second Data'), 'second data should be emitted');
            assert.ok(!dataTitles.includes('First Data'), 'stale data must not be emitted');
        } finally {
            subscription.dispose();
            registration.dispose();
        }
    });

    test('superseding while awaiting canHandle stops the call without provideData or later providers', async () => {
        let resolveHandle: (value: boolean) => void = () => {};
        const slowHandle = new Promise<boolean>((resolve) => {
            resolveHandle = resolve;
        });
        const slowCanHandleCalls: string[][] = [];
        const slowProvideDataCalls: string[][] = [];
        const slowProvider: TimelineDataProvider = {
            id: 'test.slow',
            displayName: 'Slow',
            canHandle(resources) {
                slowCanHandleCalls.push(resources.map((uri) => uri.toString()));
                return slowHandle;
            },
            provideData(resources) {
                slowProvideDataCalls.push(resources.map((uri) => uri.toString()));
                return { title: 'Slow Data', items: [{ start: 1, end: 2 }] };
            }
        };
        const targetCanHandleCalls: string[][] = [];
        const targetProvideDataCalls: string[][] = [];
        const targetProvider: TimelineDataProvider = {
            id: 'test.target',
            displayName: 'Target',
            canHandle(resources) {
                targetCanHandleCalls.push(resources.map((uri) => uri.toString()));
                return true;
            },
            provideData(resources) {
                targetProvideDataCalls.push(resources.map((uri) => uri.toString()));
                return {
                    title: 'Target Data',
                    items: [{ id: 'target-1', label: 'Target', lane: 'Lane', start: 1, end: 2 }]
                };
            }
        };
        const laterCanHandleCalls: string[][] = [];
        const laterProvider: TimelineDataProvider = {
            id: 'test.later',
            displayName: 'Later',
            canHandle(resources) {
                laterCanHandleCalls.push(resources.map((uri) => uri.toString()));
                return true;
            },
            provideData: () => ({ title: 'Later Data', items: [{ start: 1, end: 2 }] })
        };
        const registrations = [
            api.registerDataProvider(slowProvider),
            api.registerDataProvider(targetProvider),
            api.registerDataProvider(laterProvider)
        ];
        try {
            const uri = gpxUri('supersede.gpx');
            const first = api.showResources([uri], { reveal: false });
            await waitFor(
                () => slowCanHandleCalls.length === 1,
                3000,
                'slow provider canHandle pending'
            );

            const second = await api.showResources([uri], {
                providerId: 'test.target',
                reveal: false
            });
            if (second.status !== 'shown') {
                assert.fail(`expected shown, got ${second.status}`);
            }
            assert.strictEqual(second.data.title, 'Target Data');

            resolveHandle(true);
            const firstResult = await first;
            assert.deepStrictEqual(firstResult, { status: 'cancelled' });
            assert.strictEqual(slowProvideDataCalls.length, 0);
            assert.strictEqual(targetCanHandleCalls.length, 0);
            assert.strictEqual(targetProvideDataCalls.length, 1);
            assert.strictEqual(laterCanHandleCalls.length, 0);
            assert.strictEqual(api.getData().title, 'Target Data');
        } finally {
            for (const registration of registrations) {
                registration.dispose();
            }
        }
    });

    test('api.setData supersedes an in-flight provider call', async () => {
        const queue = createQueueProvider('test.slow');
        const registration = api.registerDataProvider(queue.provider);
        try {
            const call = api.showResources([gpxUri('set-data.gpx')], { reveal: false });
            await waitFor(() => queue.pending.length === 1, 3000, 'provider call pending');

            api.setData({
                id: 'api-new',
                title: 'API New',
                sourceKind: 'api',
                items: [{ id: 'api-1', label: 'API', lane: 'Lane', start: 1, end: 2 }]
            });
            assert.strictEqual(queue.pending[0].token.isCancellationRequested, true);
            assert.strictEqual(api.getData().id, 'api-new');

            queue.pending[0].deferred.resolve({
                title: 'Provider Data',
                items: [{ id: 'provider-1', label: 'Provider', lane: 'Lane', start: 1, end: 2 }]
            });
            const result = await call;
            assert.deepStrictEqual(result, { status: 'cancelled' });
            assert.strictEqual(api.getData().id, 'api-new');
            assert.strictEqual(api.getData().sourceKind, 'api');
            await waitFor(
                async () => {
                    const state = await getWebviewState();
                    return state.dataId === 'api-new';
                },
                3000,
                'webview keeps api data'
            );
        } finally {
            registration.dispose();
        }
    });

    test('host loadSampleTrace and clearData supersede an in-flight provider call', async () => {
        const queue = createQueueProvider('test.slow');
        const registration = api.registerDataProvider(queue.provider);
        try {
            const uri = gpxUri('host.gpx');
            const first = api.showResources([uri], { reveal: false });
            await waitFor(() => queue.pending.length === 1, 3000, 'first provider call pending');
            await vscode.commands.executeCommand('vscodeTimeline.loadSampleTrace');
            await waitFor(
                () => api.getData().sourceKind === 'sample',
                3000,
                'sample trace loaded'
            );
            assert.strictEqual(queue.pending[0].token.isCancellationRequested, true);
            queue.pending[0].deferred.resolve({
                title: 'Provider Data',
                items: [{ start: 1, end: 2 }]
            });
            assert.deepStrictEqual(await first, { status: 'cancelled' });
            assert.strictEqual(api.getData().id, 'sample-trace');

            const second = api.showResources([uri], { reveal: false });
            await waitFor(() => queue.pending.length === 2, 3000, 'second provider call pending');
            await vscode.commands.executeCommand('vscodeTimeline.clearData');
            await waitFor(
                () => api.getData().sourceKind === 'empty',
                3000,
                'empty timeline loaded'
            );
            assert.strictEqual(queue.pending[1].token.isCancellationRequested, true);
            queue.pending[1].deferred.resolve({
                title: 'Provider Data',
                items: [{ start: 1, end: 2 }]
            });
            assert.deepStrictEqual(await second, { status: 'cancelled' });
            assert.strictEqual(api.getData().id, 'empty-timeline');
            assert.deepStrictEqual(api.getData().items, []);
        } finally {
            registration.dispose();
        }
    });

    test('an editor selection load supersedes an in-flight provider call', async () => {
        await setFollowEditorSelection(true);
        const queue = createQueueProvider('test.slow');
        const registration = api.registerDataProvider(queue.provider);
        try {
            const call = api.showResources([gpxUri('editor.gpx')], { reveal: false });
            await waitFor(() => queue.pending.length === 1, 3000, 'provider call pending');
            const token = queue.pending[0].token;

            const editor = await openTraceDocument([1, 3]);
            await waitFor(
                () => api.getData().sourceKind === 'selection' && api.getData().items.length === 3,
                5000,
                'editor selection data'
            );
            assert.strictEqual(token.isCancellationRequested, true);

            queue.pending[0].deferred.resolve({
                title: 'Provider Data',
                items: [{ start: 1, end: 2 }]
            });
            const result = await call;
            assert.deepStrictEqual(result, { status: 'cancelled' });
            assert.strictEqual(api.getData().sourceKind, 'selection');
            assert.strictEqual(api.getData().items.length, 3);
            assert.strictEqual(api.getData().title.startsWith('Selection:'), true);

            editor.selection = new vscode.Selection(0, 0, 0, 0);
            await waitFor(
                () => api.getData().sourceKind === 'empty',
                5000,
                'editor selection cleared'
            );
        } finally {
            clearActiveEditorSelection();
            await setFollowEditorSelection(true);
            registration.dispose();
        }
    });
});
