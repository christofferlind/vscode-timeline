import * as assert from 'assert';
import * as vscode from 'vscode';
import type {
    ContributedTimelineData,
    TimelineApi,
    TimelineDataProvider,
    TimelineSelectionEvent
} from '../../services/api.js';
import type { TimelineDataProviderInfo } from '../../shared/timelineTypes.js';
import {
    getApi,
    getWebviewState,
    invoke,
    openTraceDocument,
    setFollowEditorSelection,
    waitFor
} from '../testUtils/integrationHelpers.js';

interface GpxProviderCall {
    resources: string[];
    token: vscode.CancellationToken;
}

interface GpxProviderHarness {
    provider: TimelineDataProvider;
    calls: GpxProviderCall[];
}

function gpxUri(name: string): vscode.Uri {
    return vscode.Uri.file(`/workspace/${name}`);
}

function createGpxProvider(options?: {
    id?: string;
    displayName?: string;
    contribute?: (resources: readonly vscode.Uri[]) => ContributedTimelineData;
}): GpxProviderHarness {
    const calls: GpxProviderCall[] = [];
    const provider: TimelineDataProvider = {
        id: options?.id ?? 'example.gpx',
        displayName: options?.displayName ?? 'GPX tracks',
        canHandle(resources) {
            return (
                resources.length > 0 &&
                resources.every((uri) => uri.path.toLowerCase().endsWith('.gpx'))
            );
        },
        provideData(resources, context) {
            calls.push({
                resources: resources.map((uri) => uri.toString()),
                token: context.cancellationToken
            });
            context.log(`GPX resources: ${resources.length}`);
            if (options?.contribute) {
                return options.contribute(resources);
            }
            return {
                items: resources.map((uri, index) => ({
                    start: index * 10 + 1,
                    end: index * 10 + 5,
                    sourceUri: uri.toString()
                }))
            };
        }
    };
    return { provider, calls };
}

function createSimpleProvider(id: string, displayName: string, asyncProvider = false): TimelineDataProvider {
    if (asyncProvider) {
        return {
            id,
            displayName,
            async canHandle() {
                return true;
            },
            async provideData() {
                return { items: [{ start: 1, end: 2 }] };
            }
        };
    }
    return {
        id,
        displayName,
        canHandle: () => true,
        provideData: () => ({ items: [{ start: 1, end: 2 }] })
    };
}

function assertErrorMessage(action: () => unknown, expected: string): void {
    let thrown: unknown;
    try {
        action();
    } catch (error) {
        thrown = error;
    }
    assert.ok(thrown instanceof Error, `expected Error with message "${expected}"`);
    assert.strictEqual(thrown.message, expected);
}

function clearActiveEditorSelection(): void {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
        editor.selection = new vscode.Selection(0, 0, 0, 0);
    }
}

suite('Timeline data providers', () => {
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

    test('registers sync and async providers in order with mutation-safe snapshots', () => {
        const events: TimelineDataProviderInfo[][] = [];
        const mutatingSubscription = api.onDidChangeDataProviders((providers) => {
            const mutable = providers as TimelineDataProviderInfo[];
            if (mutable.length > 0) {
                mutable[0].displayName = 'Mutated';
                mutable.push({ id: 'injected', displayName: 'Injected' });
            }
        });
        const observingSubscription = api.onDidChangeDataProviders((providers) => {
            events.push(providers.map((info) => ({ ...info })));
        });
        const disposables: vscode.Disposable[] = [];
        try {
            assert.deepStrictEqual(api.getDataProviders(), []);
            disposables.push(
                api.registerDataProvider(createSimpleProvider('test.sync', '  Sync Provider  '))
            );
            disposables.push(
                api.registerDataProvider(createSimpleProvider('test.async', 'Async Provider', true))
            );

            const expected: TimelineDataProviderInfo[] = [
                { id: 'test.sync', displayName: 'Sync Provider' },
                { id: 'test.async', displayName: 'Async Provider' }
            ];
            assert.deepStrictEqual(events, [
                [{ id: 'test.sync', displayName: 'Sync Provider' }],
                expected
            ]);
            assert.deepStrictEqual(api.getDataProviders(), expected);

            const mutableList = api.getDataProviders() as TimelineDataProviderInfo[];
            mutableList[0].displayName = 'Changed';
            mutableList.push({ id: 'extra', displayName: 'Extra' });
            assert.deepStrictEqual(api.getDataProviders(), expected);

            const eventCount = events.length;
            observingSubscription.dispose();
            disposables[0].dispose();
            assert.strictEqual(events.length, eventCount, 'disposed listener should not fire');
            assert.deepStrictEqual(api.getDataProviders(), [
                { id: 'test.async', displayName: 'Async Provider' }
            ]);
        } finally {
            mutatingSubscription.dispose();
            observingSubscription.dispose();
            for (const disposable of disposables) {
                disposable.dispose();
            }
        }
    });

    test('rejects invalid and duplicate providers with deterministic messages', () => {
        let changeCount = 0;
        const subscription = api.onDidChangeDataProviders(() => {
            changeCount += 1;
        });
        const disposables: vscode.Disposable[] = [];
        try {
            assert.deepStrictEqual(api.getDataProviders(), []);
            assertErrorMessage(
                () => api.registerDataProvider(null as unknown as TimelineDataProvider),
                'Timeline data provider must be an object.'
            );
            assertErrorMessage(
                () => api.registerDataProvider([] as unknown as TimelineDataProvider),
                'Timeline data provider must be an object.'
            );
            assertErrorMessage(
                () => api.registerDataProvider({} as TimelineDataProvider),
                'Timeline data provider requires a non-empty id.'
            );
            assertErrorMessage(
                () =>
                    api.registerDataProvider({
                        id: '   ',
                        displayName: 'Name',
                        canHandle: () => true,
                        provideData: () => ({ items: [] })
                    }),
                'Timeline data provider requires a non-empty id.'
            );
            assertErrorMessage(
                () =>
                    api.registerDataProvider({
                        id: 'blank-name',
                        displayName: '  ',
                        canHandle: () => true,
                        provideData: () => ({ items: [] })
                    }),
                'Timeline data provider requires a non-empty displayName.'
            );
            assertErrorMessage(
                () =>
                    api.registerDataProvider({
                        id: 'no-can-handle',
                        displayName: 'No Can Handle',
                        provideData: () => ({ items: [] })
                    } as unknown as TimelineDataProvider),
                'Timeline data provider requires a canHandle function.'
            );
            assertErrorMessage(
                () =>
                    api.registerDataProvider({
                        id: 'bad-can-handle',
                        displayName: 'Bad Can Handle',
                        canHandle: 'nope',
                        provideData: () => ({ items: [] })
                    } as unknown as TimelineDataProvider),
                'Timeline data provider requires a canHandle function.'
            );
            assertErrorMessage(
                () =>
                    api.registerDataProvider({
                        id: 'no-provide-data',
                        displayName: 'No Provide Data',
                        canHandle: () => true
                    } as unknown as TimelineDataProvider),
                'Timeline data provider requires a provideData function.'
            );
            const throwingProvider = {
                displayName: 'Throwing',
                canHandle: () => true,
                provideData: () => ({ items: [] })
            };
            Object.defineProperty(throwingProvider, 'id', {
                enumerable: true,
                get() {
                    throw new Error('id getter failed');
                }
            });
            assertErrorMessage(
                () => api.registerDataProvider(throwingProvider as unknown as TimelineDataProvider),
                'Timeline data provider requires a non-empty id.'
            );
            assert.strictEqual(changeCount, 0);
            assert.deepStrictEqual(api.getDataProviders(), []);

            disposables.push(
                api.registerDataProvider(createSimpleProvider('dup.id', 'First Provider'))
            );
            assert.strictEqual(changeCount, 1);
            assertErrorMessage(
                () =>
                    api.registerDataProvider(
                        createSimpleProvider('  dup.id  ', 'Second Provider')
                    ),
                'Timeline data provider "dup.id" is already registered.'
            );
            assert.strictEqual(changeCount, 1);
            assert.deepStrictEqual(api.getDataProviders(), [
                { id: 'dup.id', displayName: 'First Provider' }
            ]);

            const firstRegistration = api.registerDataProvider(
                createSimpleProvider('re-register.id', 'First')
            );
            disposables.push(firstRegistration);
            const eventsBeforeDispose = changeCount;
            firstRegistration.dispose();
            assert.strictEqual(changeCount, eventsBeforeDispose + 1);
            firstRegistration.dispose();
            assert.strictEqual(changeCount, eventsBeforeDispose + 1);

            const secondRegistration = api.registerDataProvider(
                createSimpleProvider('re-register.id', 'Second')
            );
            disposables.push(secondRegistration);
            firstRegistration.dispose();
            const listed = api.getDataProviders().filter((info) => info.id === 're-register.id');
            assert.deepStrictEqual(listed, [{ id: 're-register.id', displayName: 'Second' }]);
            secondRegistration.dispose();
            assert.deepStrictEqual(
                api.getDataProviders().filter((info) => info.id === 're-register.id'),
                []
            );
        } finally {
            subscription.dispose();
            for (const disposable of disposables) {
                disposable.dispose();
            }
        }
    });

    test('unregistering a provider keeps displayed data intact', async () => {
        const harness = createGpxProvider();
        const registration = api.registerDataProvider(harness.provider);
        try {
            const result = await api.showResources([gpxUri('kept.gpx')], { reveal: false });
            if (result.status !== 'shown') {
                assert.fail(`expected shown, got ${result.status}`);
            }
            const shown = result.data;
            registration.dispose();
            assert.deepStrictEqual(api.getDataProviders(), []);
            assert.strictEqual(api.getData(), shown);
            assert.strictEqual(api.getData().sourceKind, 'provider');
            assert.deepStrictEqual(api.getData().provider, {
                id: 'example.gpx',
                displayName: 'GPX tracks'
            });
            await waitFor(
                async () => {
                    const state = await getWebviewState();
                    return (
                        state.dataId === shown.id &&
                        state.sourceLabel === 'Extension: GPX tracks' &&
                        state.range === null
                    );
                },
                3000,
                'webview keeps provider data after unregister'
            );
        } finally {
            registration.dispose();
        }
    });

    test('shows multi-resource provider data and updates every surface', async () => {
        const harness = createGpxProvider({
            displayName: '  GPX tracks  ',
            contribute: () =>
                ({
                    domain: { start: 0, end: 10 },
                    sourceKind: 'sample',
                    provider: { id: 'spoofed', displayName: 'Spoofed' },
                    items: [
                        { start: 0, end: 1 },
                        { id: 'gpx-second', label: 'Second', lane: 'Tracks', start: 2, end: 3 }
                    ]
                }) as unknown as ContributedTimelineData
        });
        const registration = api.registerDataProvider(harness.provider);
        const events: TimelineSelectionEvent[] = [];
        const subscription = api.onDidChangeSelection((event) => {
            events.push(event);
        });
        const editor = await openTraceDocument(null);
        const documentUri = editor.document.uri.toString();
        try {
            api.setData({
                id: 'pre-provider',
                title: 'Pre Provider',
                sourceKind: 'api',
                items: [
                    {
                        id: 'pre-1',
                        label: 'Pre 1',
                        lane: 'Lane',
                        start: 0,
                        end: 10,
                        sourceUri: documentUri,
                        sourceLine: 2
                    }
                ]
            });
            assert.strictEqual(api.setSelection({ start: 0, end: 10 }), true);
            await waitFor(
                async () => {
                    const lines = await invoke<number[]>('vscodeTimeline._test.getMarkedLines');
                    return lines.length === 1 && lines[0] === 2;
                },
                3000,
                'pre-provider marked lines'
            );
            events.length = 0;

            const first = gpxUri('first.gpx');
            const second = gpxUri('second.gpx');
            const firstString = first.toString();
            const secondString = second.toString();
            const result = await api.showResources([first, second], { reveal: false });
            if (result.status !== 'shown') {
                assert.fail(`expected shown, got ${result.status}`);
            }
            const data = result.data;

            assert.strictEqual(harness.calls.length, 1);
            assert.deepStrictEqual(harness.calls[0].resources, [firstString, secondString]);
            assert.strictEqual(data, api.getData());
            assert.strictEqual(data.sourceKind, 'provider');
            assert.deepStrictEqual(data.provider, {
                id: 'example.gpx',
                displayName: 'GPX tracks'
            });
            assert.strictEqual(data.title, 'GPX tracks');
            assert.strictEqual(
                data.id,
                `provider:example.gpx:${firstString},${secondString}`
            );
            assert.strictEqual(data.sourceUri, undefined);
            assert.deepStrictEqual(data.domain, { start: 0, end: 10 });
            assert.strictEqual(data.items.length, 2);
            assert.strictEqual(data.items[0].id, `${data.id}:1`);
            assert.strictEqual(data.items[0].label, 'Item 1');
            assert.strictEqual(data.items[0].lane, 'Events');
            assert.strictEqual(data.items[0].start, 0);
            assert.strictEqual(data.items[0].end, 1);
            assert.strictEqual(data.items[1].id, 'gpx-second');
            assert.strictEqual(data.items[1].label, 'Second');
            assert.strictEqual(data.items[1].lane, 'Tracks');

            assert.strictEqual(events.length, 1);
            assert.strictEqual(events[0].source, 'provider');
            assert.strictEqual(events[0].range, null);
            assert.deepStrictEqual(events[0].items, []);
            assert.strictEqual(events[0].dataId, data.id);
            assert.strictEqual(events[0].windowChanged, true);

            await waitFor(
                async () => {
                    const state = await getWebviewState();
                    return (
                        state.dataId === data.id &&
                        state.range === null &&
                        state.sourceLabel === 'Extension: GPX tracks' &&
                        !state.context.timelineHasSelection &&
                        state.itemsInRange.length === 0
                    );
                },
                5000,
                'webview provider data'
            );
            const state = await getWebviewState();
            assert.strictEqual(state.sourceLabel, 'Extension: GPX tracks');
            assert.strictEqual(
                await invoke<string>('vscodeTimeline._test.getStatusBarText'),
                '$(symbol-event) Timeline: 2 points'
            );
            assert.deepStrictEqual(await invoke<number[]>('vscodeTimeline._test.getMarkedLines'), []);
        } finally {
            subscription.dispose();
            registration.dispose();
            editor.selection = new vscode.Selection(0, 0, 0, 0);
        }
    });

    test('shows single-resource provider data with default reveal and derived defaults', async () => {
        const harness = createGpxProvider({
            displayName: '  GPX tracks  ',
            contribute: () => ({ items: [{ start: 7, end: 8 }] })
        });
        const registration = api.registerDataProvider(harness.provider);
        try {
            const single = gpxUri('single.gpx');
            const singleString = single.toString();
            const result = await api.showResources([single]);
            if (result.status !== 'shown') {
                assert.fail(`expected shown, got ${result.status}`);
            }
            const data = result.data;
            assert.deepStrictEqual(harness.calls[0].resources, [singleString]);
            assert.strictEqual(data, api.getData());
            assert.strictEqual(data.sourceKind, 'provider');
            assert.deepStrictEqual(data.provider, {
                id: 'example.gpx',
                displayName: 'GPX tracks'
            });
            assert.strictEqual(data.title, 'GPX tracks');
            assert.strictEqual(data.id, `provider:example.gpx:${singleString}`);
            assert.strictEqual(data.sourceUri, singleString);
            assert.strictEqual(data.domain, undefined);
            assert.strictEqual(data.items.length, 1);
            assert.strictEqual(data.items[0].id, `${data.id}:1`);
            assert.strictEqual(data.items[0].label, 'Item 1');
            assert.strictEqual(data.items[0].lane, 'Events');
            assert.strictEqual(data.items[0].start, 7);
            assert.strictEqual(data.items[0].end, 8);
        } finally {
            registration.dispose();
        }
    });

    test('preserves contributed title, id, sourceUri, and domain', async () => {
        const single = gpxUri('contributed.gpx');
        const singleString = single.toString();
        const harness = createGpxProvider({
            contribute: () => ({
                id: 'custom-gpx',
                title: 'Custom GPX',
                sourceUri: singleString,
                domain: { start: 0, end: 20 },
                items: [
                    {
                        id: 'custom-item',
                        label: 'Custom',
                        lane: 'Track',
                        start: 5,
                        end: 6
                    }
                ]
            })
        });
        const registration = api.registerDataProvider(harness.provider);
        try {
            const result = await api.showResources([single], { reveal: false });
            if (result.status !== 'shown') {
                assert.fail(`expected shown, got ${result.status}`);
            }
            const data = result.data;
            assert.strictEqual(data.id, 'custom-gpx');
            assert.strictEqual(data.title, 'Custom GPX');
            assert.strictEqual(data.sourceUri, singleString);
            assert.deepStrictEqual(data.domain, { start: 0, end: 20 });
            assert.deepStrictEqual(data.provider, {
                id: 'example.gpx',
                displayName: 'GPX tracks'
            });
            assert.strictEqual(data.items.length, 1);
            assert.deepStrictEqual(data.items[0], {
                id: 'custom-item',
                label: 'Custom',
                lane: 'Track',
                start: 5,
                end: 6
            });
        } finally {
            registration.dispose();
        }
    });
});
