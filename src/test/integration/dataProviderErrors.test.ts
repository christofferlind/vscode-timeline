import * as assert from 'assert';
import * as vscode from 'vscode';
import type {
    ContributedTimelineData,
    ShowResourcesOptions,
    TimelineApi,
    TimelineDataProvider,
    TimelineDataProviderContext
} from '../../services/api.js';
import {
    approxRange,
    getApi,
    getSnapshot,
    getWebviewState,
    invoke,
    setFollowEditorSelection,
    waitFor
} from '../testUtils/integrationHelpers.js';

interface RecordingProviderOptions {
    id: string;
    displayName?: string;
    canHandle: (resources: readonly vscode.Uri[]) => boolean | Promise<boolean>;
    provideData: (
        resources: readonly vscode.Uri[],
        context: TimelineDataProviderContext
    ) => ContributedTimelineData | Promise<ContributedTimelineData>;
}

interface RecordingProvider {
    provider: TimelineDataProvider;
    canHandleCalls: string[][];
    provideDataCalls: string[][];
    tokens: vscode.CancellationToken[];
}

interface Deferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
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

function createRecordingProvider(options: RecordingProviderOptions): RecordingProvider {
    const canHandleCalls: string[][] = [];
    const provideDataCalls: string[][] = [];
    const tokens: vscode.CancellationToken[] = [];
    const provider: TimelineDataProvider = {
        id: options.id,
        displayName: options.displayName ?? options.id,
        canHandle(resources) {
            canHandleCalls.push(resources.map((uri) => uri.toString()));
            return options.canHandle(resources);
        },
        provideData(resources, context) {
            provideDataCalls.push(resources.map((uri) => uri.toString()));
            tokens.push(context.cancellationToken);
            return options.provideData(resources, context);
        }
    };
    return { provider, canHandleCalls, provideDataCalls, tokens };
}

function createThrowingContributed(): unknown {
    const contributed: Record<string, unknown> = {};
    Object.defineProperty(contributed, 'items', {
        enumerable: true,
        get() {
            throw new Error('items getter failed');
        }
    });
    return contributed;
}

function clearActiveEditorSelection(): void {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
        editor.selection = new vscode.Selection(0, 0, 0, 0);
    }
}

suite('Timeline data provider selection and errors', () => {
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

    test('selects an explicit providerId without calling canHandle', async () => {
        const providerA = createRecordingProvider({
            id: 'test.a',
            canHandle: () => true,
            provideData: () => ({ title: 'A', items: [{ id: 'a-1', start: 1, end: 2 }] })
        });
        const providerB = createRecordingProvider({
            id: 'test.b',
            canHandle: () => true,
            provideData: () => ({ title: 'B', items: [{ id: 'b-1', start: 1, end: 2 }] })
        });
        const registrationA = api.registerDataProvider(providerA.provider);
        const registrationB = api.registerDataProvider(providerB.provider);
        const uri = gpxUri('named.gpx');
        try {
            const result = await api.showResources([uri], {
                providerId: 'test.b',
                reveal: false
            });
            if (result.status !== 'shown') {
                assert.fail(`expected shown, got ${result.status}`);
            }
            assert.strictEqual(result.data.title, 'B');
            assert.strictEqual(providerA.canHandleCalls.length, 0);
            assert.strictEqual(providerB.canHandleCalls.length, 0);
            assert.strictEqual(providerA.provideDataCalls.length, 0);
            assert.strictEqual(providerB.provideDataCalls.length, 1);
            assert.deepStrictEqual(providerB.provideDataCalls[0], [uri.toString()]);
            const shownData = api.getData();

            const unknown = await api.showResources([uri], {
                providerId: 'missing.provider',
                reveal: false
            });
            if (unknown.status !== 'error') {
                assert.fail(`expected error, got ${unknown.status}`);
            }
            assert.strictEqual(unknown.message, 'Unknown Timeline data provider "missing.provider"');
            assert.strictEqual(providerB.provideDataCalls.length, 1);
            assert.strictEqual(api.getData(), shownData);

            const emptyId = await api.showResources([uri], { providerId: '', reveal: false });
            if (emptyId.status !== 'error') {
                assert.fail(`expected error, got ${emptyId.status}`);
            }
            assert.strictEqual(emptyId.message, 'Unknown Timeline data provider ""');
            assert.strictEqual(api.getData(), shownData);
        } finally {
            registrationA.dispose();
            registrationB.dispose();
        }
    });

    test('treats non-string providerId and invalid options as omitted, and reports unhandled', async () => {
        const harness = createRecordingProvider({
            id: 'test.scan',
            canHandle: (resources) =>
                resources.length > 0 &&
                resources.every((uri) => uri.path.toLowerCase().endsWith('.gpx')),
            provideData: () => ({
                title: 'Scan',
                items: [{ id: 'scan-1', start: 1, end: 2 }]
            })
        });
        const registration = api.registerDataProvider(harness.provider);
        const uri = gpxUri('scan.gpx');
        try {
            const nonStringProviderId = await api.showResources([uri], {
                providerId: 123 as unknown as string,
                reveal: false
            });
            if (nonStringProviderId.status !== 'shown') {
                assert.fail(`expected shown, got ${nonStringProviderId.status}`);
            }
            assert.strictEqual(nonStringProviderId.data.title, 'Scan');
            assert.strictEqual(harness.canHandleCalls.length, 1);

            const stringOptions = await api.showResources(
                [uri],
                'not-options' as unknown as ShowResourcesOptions
            );
            if (stringOptions.status !== 'shown') {
                assert.fail(`expected shown, got ${stringOptions.status}`);
            }
            assert.strictEqual(harness.canHandleCalls.length, 2);
            assert.strictEqual(harness.provideDataCalls.length, 2);

            const arrayOptions = await api.showResources(
                [uri],
                [] as unknown as ShowResourcesOptions
            );
            if (arrayOptions.status !== 'shown') {
                assert.fail(`expected shown, got ${arrayOptions.status}`);
            }
            assert.strictEqual(harness.canHandleCalls.length, 3);
            assert.strictEqual(harness.provideDataCalls.length, 3);

            const unhandled = await api.showResources([vscode.Uri.file('/workspace/notes.txt')], {
                reveal: false
            });
            assert.deepStrictEqual(unhandled, { status: 'unhandled' });
            assert.strictEqual(harness.canHandleCalls.length, 4);
            assert.strictEqual(harness.provideDataCalls.length, 3);
        } finally {
            registration.dispose();
        }
    });

    test('logs canHandle rejection and falls through to the next provider', async () => {
        const failing = createRecordingProvider({
            id: 'test.fail',
            canHandle: async () => {
                throw new Error('cannot inspect');
            },
            provideData: () => ({
                title: 'Should Not Run',
                items: [{ id: 'fail-1', start: 1, end: 2 }]
            })
        });
        const next = createRecordingProvider({
            id: 'test.next',
            canHandle: () => true,
            provideData: () => ({
                title: 'Next Provider',
                items: [{ id: 'next-1', start: 1, end: 2 }]
            })
        });
        const registrationFail = api.registerDataProvider(failing.provider);
        const registrationNext = api.registerDataProvider(next.provider);
        try {
            const result = await api.showResources([gpxUri('fallthrough.gpx')], { reveal: false });
            if (result.status !== 'shown') {
                assert.fail(`expected shown, got ${result.status}`);
            }
            assert.strictEqual(result.data.title, 'Next Provider');
            assert.strictEqual(failing.canHandleCalls.length, 1);
            assert.strictEqual(failing.provideDataCalls.length, 0);
            assert.strictEqual(next.canHandleCalls.length, 1);
            assert.strictEqual(next.provideDataCalls.length, 1);
        } finally {
            registrationFail.dispose();
            registrationNext.dispose();
        }
    });

    test('returns exact provideData error and leaves previous data, selection, and notice intact', async () => {
        const bad = createRecordingProvider({
            id: 'test.bad',
            canHandle: () => true,
            provideData: () => {
                throw new Error('parse exploded');
            }
        });
        const registration = api.registerDataProvider(bad.provider);
        try {
            api.setData({
                id: 'previous-api',
                title: 'Previous API',
                sourceKind: 'api',
                domain: { start: 1, end: 10 },
                items: [
                    { id: 'prev-1', label: 'Previous', lane: 'Lane', start: 1, end: 10 }
                ]
            });
            assert.strictEqual(api.setSelection({ start: 2, end: 5 }), true);
            const previousData = api.getData();
            const previousNotice = (await getSnapshot()).notice;
            await waitFor(
                async () => {
                    const state = await getWebviewState();
                    return state.dataId === 'previous-api' && state.range !== null;
                },
                3000,
                'previous state visible in webview'
            );
            const events: unknown[] = [];
            const subscription = api.onDidChangeSelection((event) => {
                events.push(event);
            });
            try {
                const result = await api.showResources([gpxUri('broken.gpx')], {
                    providerId: 'test.bad',
                    reveal: false
                });
                if (result.status !== 'error') {
                    assert.fail(`expected error, got ${result.status}`);
                }
                assert.strictEqual(
                    result.message,
                    'Timeline data provider "test.bad" failed: parse exploded'
                );
                assert.strictEqual(api.getData(), previousData);
                approxRange(api.getSelection(), { start: 2, end: 5 });
                assert.strictEqual((await getSnapshot()).notice, previousNotice);
                assert.strictEqual(events.length, 0);
                const state = await getWebviewState();
                assert.strictEqual(state.dataId, 'previous-api');
                assert.strictEqual(state.sourceLabel, 'Extension API');
            } finally {
                subscription.dispose();
            }
        } finally {
            registration.dispose();
        }
    });

    test('returns errors for malformed and empty contributed data', async () => {
        let contributed: unknown = null;
        const harness = createRecordingProvider({
            id: 'test.data',
            canHandle: () => true,
            provideData: () => contributed as ContributedTimelineData
        });
        const registration = api.registerDataProvider(harness.provider);
        const uri = gpxUri('data.gpx');
        try {
            const cases: Array<{ label: string; value: unknown; message: string }> = [
                {
                    label: 'non-array items',
                    value: { items: 'not-array' },
                    message: 'Provider "test.data" returned invalid timeline data.'
                },
                {
                    label: 'null data',
                    value: null,
                    message: 'Provider "test.data" returned invalid timeline data.'
                },
                {
                    label: 'throwing getter',
                    value: createThrowingContributed(),
                    message: 'Provider "test.data" returned invalid timeline data.'
                },
                {
                    label: 'empty items',
                    value: { items: [] },
                    message: 'Provider "test.data" returned no valid timeline items.'
                },
                {
                    label: 'invalid item',
                    value: { items: [{ start: 'nope', end: 1 }] },
                    message: 'Provider "test.data" returned no valid timeline items.'
                }
            ];
            for (const testCase of cases) {
                contributed = testCase.value;
                const result = await api.showResources([uri], {
                    providerId: 'test.data',
                    reveal: false
                });
                if (result.status !== 'error') {
                    assert.fail(`${testCase.label}: expected error, got ${result.status}`);
                }
                assert.strictEqual(result.message, testCase.message, testCase.label);
                assert.strictEqual(api.getData().id, 'sample-trace');
                assert.strictEqual(api.getSelection(), null);
            }
        } finally {
            registration.dispose();
        }
    });

    test('returns unhandled for empty resources and error for malformed resources', async () => {
        const harness = createRecordingProvider({
            id: 'test.resources',
            canHandle: () => true,
            provideData: () => ({ items: [{ start: 1, end: 2 }] })
        });
        const registration = api.registerDataProvider(harness.provider);
        try {
            const empty = await api.showResources([]);
            assert.deepStrictEqual(empty, { status: 'unhandled' });

            const malformedInputs: Array<{ label: string; resources: unknown }> = [
                { label: 'non-array', resources: 'not-an-array' },
                { label: 'string element', resources: ['file:///workspace/string.gpx'] },
                { label: 'primitive element', resources: [42] },
                {
                    label: 'array element',
                    resources: [[vscode.Uri.file('/workspace/nested.gpx')]]
                },
                {
                    label: 'throwing toString',
                    resources: [
                        {
                            toString() {
                                throw new Error('toString failed');
                            }
                        }
                    ]
                },
                { label: 'non-string toString', resources: [{ toString: () => 123 }] },
                { label: 'missing toString', resources: [Object.create(null) as unknown] }
            ];
            for (const input of malformedInputs) {
                const result = await api.showResources(input.resources as vscode.Uri[], {
                    reveal: false
                });
                if (result.status !== 'error') {
                    assert.fail(`${input.label}: expected error, got ${result.status}`);
                }
                assert.strictEqual(
                    result.message,
                    'Invalid resources passed to showResources.',
                    input.label
                );
            }
            assert.strictEqual(harness.canHandleCalls.length, 0);
            assert.strictEqual(harness.provideDataCalls.length, 0);
            assert.strictEqual(api.getData().id, 'sample-trace');
        } finally {
            registration.dispose();
        }
    });

    test('does not cancel an active call for empty or malformed input', async () => {
        const deferred = createDeferred<ContributedTimelineData>();
        const harness = createRecordingProvider({
            id: 'test.slow',
            canHandle: () => true,
            provideData: () => deferred.promise
        });
        const registration = api.registerDataProvider(harness.provider);
        try {
            const active = api.showResources([gpxUri('active.gpx')], { reveal: false });
            await waitFor(
                () => harness.tokens.length === 1,
                3000,
                'provider provideData invoked'
            );

            assert.deepStrictEqual(await api.showResources([]), { status: 'unhandled' });
            const malformed = await api.showResources('bad' as unknown as vscode.Uri[]);
            if (malformed.status !== 'error') {
                assert.fail(`expected error, got ${malformed.status}`);
            }
            assert.strictEqual(malformed.message, 'Invalid resources passed to showResources.');
            assert.strictEqual(harness.tokens.length, 1);
            assert.strictEqual(harness.tokens[0].isCancellationRequested, false);

            deferred.resolve({
                title: 'Active Result',
                items: [{ id: 'active-1', start: 1, end: 2 }]
            });
            const result = await active;
            if (result.status !== 'shown') {
                assert.fail(`expected shown, got ${result.status}`);
            }
            assert.strictEqual(result.data.title, 'Active Result');
            assert.strictEqual(api.getData(), result.data);
        } finally {
            registration.dispose();
        }
    });
});
