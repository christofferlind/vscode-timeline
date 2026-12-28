import * as vscode from 'vscode';
import { createTimelineApi } from './services/api.js';
import type { TimelineApi } from './services/api.js';
import { createSampleTrace } from './services/sampleTrace.js';
import { createEmptyTimelineData } from './services/emptyTimeline.js';
import { TimelineController } from './timeline/timelineController.js';
import { TimelineViewProvider } from './timeline/timelineViewProvider.js';
import { TimelineStatusBar } from './timeline/statusBar.js';
import { EditorMarkerService } from './timeline/editorMarkers.js';
import { EditorSelectionSync } from './timeline/editorSelectionSync.js';
import { extractItemId } from './services/commandArgs.js';
import { isTestPointerEvent, isTimeRange } from './shared/protocol.js';
import type { HostToWebviewMessage } from './shared/protocol.js';
import { fitDomain, zoomToItem } from './shared/rangeMath.js';

export type {
    TimelineApi,
    TimelineSelectionEvent,
    TimelineDataProviderContext,
    ContributedTimelineItem,
    ContributedTimelineData,
    TimelineDataProvider,
    ShowResourcesOptions,
    ShowResourcesResult,
    TimelineDataProviderInfo,
    TimeRange,
    TimelineItem,
    TimelineData,
    TimelineSourceKind,
    RangeChangeSource
} from './services/api.js';

export function activate(context: vscode.ExtensionContext): TimelineApi {
    const outputChannel = vscode.window.createOutputChannel('Timeline');
    let outputChannelDisposed = false;
    context.subscriptions.push({
        dispose: () => {
            outputChannelDisposed = true;
            outputChannel.dispose();
        }
    });
    const logToOutputChannel = (message: string): void => {
        if (outputChannelDisposed) {
            return;
        }
        try {
            outputChannel.appendLine(message);
        } catch {
            return;
        }
    };

    const controller = new TimelineController({ initialData: createEmptyTimelineData() });

    const revealItem = async (itemId: string): Promise<void> => {
        const snapshot = controller.getSnapshot();
        const item = snapshot.data.items.find((candidate) => candidate.id === itemId);
        if (item === undefined) {
            return;
        }
        const uriString = item.sourceUri ?? snapshot.data.sourceUri;
        if (uriString === undefined || item.sourceLine === undefined) {
            return;
        }
        if (!Number.isInteger(item.sourceLine) || item.sourceLine < 1) {
            return;
        }

        try {
            const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(uriString));
            if (document.lineCount === 0) {
                return;
            }
            const editor = await vscode.window.showTextDocument(document, {
                preview: false,
                preserveFocus: false
            });
            const lineIndex = Math.min(Math.max(0, item.sourceLine - 1), document.lineCount - 1);
            const line = document.lineAt(lineIndex);
            const range = new vscode.Range(lineIndex, 0, lineIndex, line.text.length);
            editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            outputChannel.appendLine(`Failed to reveal item ${itemId}: ${message}`);
        }
    };

    const provider = new TimelineViewProvider({
        extensionUri: context.extensionUri,
        controller,
        outputChannel,
        onItemActivated: (itemId) => {
            void revealItem(itemId);
        }
    });
    const statusBar = new TimelineStatusBar(controller);
    const markers = new EditorMarkerService(controller);
    const selectionSync = new EditorSelectionSync({
        controller,
        fallbackData: createEmptyTimelineData
    });

    const apiHandle = createTimelineApi({
        controller,
        reveal: async () => {
            await vscode.commands.executeCommand('workbench.view.extension.vscodeTimeline');
        },
        log: logToOutputChannel
    });

    const sendWebviewCommand = async (message: HostToWebviewMessage): Promise<void> => {
        if (provider.postMessage(message)) {
            return;
        }
        await vscode.commands.executeCommand('workbench.view.extension.vscodeTimeline');
        await provider.waitUntilReady(3000);
        provider.postMessage(message);
    };

    const zoomToItemById = (itemId: string): void => {
        const snapshot = controller.getSnapshot();
        const item = snapshot.data.items.find((candidate) => candidate.id === itemId);
        if (item === undefined) {
            return;
        }
        const domain = controller.getDomain();
        const currentViewport = snapshot.viewport ?? fitDomain(domain);
        const nextViewport = zoomToItem(currentViewport, item, domain);
        controller.setViewport(nextViewport, { origin: 'host' });
    };

    const providerRegistration = vscode.window.registerWebviewViewProvider(
        TimelineViewProvider.viewType,
        provider,
        { webviewOptions: { retainContextWhenHidden: true } }
    );
    context.subscriptions.push(
        providerRegistration,
        provider,
        statusBar,
        markers,
        selectionSync,
        { dispose: () => apiHandle.dispose() }
    );

    void vscode.commands.executeCommand(
        'setContext',
        'vscodeTimeline.hasSelection',
        controller.getRange() !== null
    );
    const unsubscribeContext = controller.subscribe((event) => {
        if (event.reason === 'range' || event.dataChanged || event.rangeChanged) {
            void vscode.commands.executeCommand(
                'setContext',
                'vscodeTimeline.hasSelection',
                event.snapshot.range !== null
            );
        }
    });
    context.subscriptions.push({ dispose: unsubscribeContext });

    context.subscriptions.push(
        vscode.commands.registerCommand('vscodeTimeline.focus', async () => {
            await vscode.commands.executeCommand('workbench.view.extension.vscodeTimeline');
        }),
        vscode.commands.registerCommand('vscodeTimeline.loadSampleTrace', () => {
            controller.setData(createSampleTrace(), { origin: 'host', notice: null });
        }),
        vscode.commands.registerCommand('vscodeTimeline.clearData', () => {
            controller.setData(createEmptyTimelineData(), { origin: 'host', notice: null });
        }),
        vscode.commands.registerCommand('vscodeTimeline.clearSelection', () => {
            controller.clearRange({ origin: 'host', source: 'clear' });
        }),
        vscode.commands.registerCommand('vscodeTimeline.zoomToSelection', async () => {
            if (controller.getRange() === null) {
                return;
            }
            await sendWebviewCommand({ type: 'zoomToSelection' });
        }),
        vscode.commands.registerCommand('vscodeTimeline.zoomIn', async () => {
            await sendWebviewCommand({ type: 'zoomIn' });
        }),
        vscode.commands.registerCommand('vscodeTimeline.zoomOut', async () => {
            await sendWebviewCommand({ type: 'zoomOut' });
        }),
        vscode.commands.registerCommand('vscodeTimeline.clearZoom', async () => {
            await sendWebviewCommand({ type: 'resetZoom' });
        }),
        vscode.commands.registerCommand('vscodeTimeline.zoomToItem', (arg: unknown) => {
            const itemId = extractItemId(arg);
            if (itemId === null) {
                return;
            }
            zoomToItemById(itemId);
        }),
        vscode.commands.registerCommand('vscodeTimeline.revealItem', (arg: unknown) => {
            const itemId = extractItemId(arg);
            if (itemId === null) {
                return Promise.resolve();
            }
            return revealItem(itemId);
        }),
        vscode.commands.registerCommand('vscodeTimeline._test.getWebviewState', (timeoutMs?: number) =>
            provider.requestWebviewState(typeof timeoutMs === 'number' ? timeoutMs : undefined)
        ),
        vscode.commands.registerCommand('vscodeTimeline._test.isWebviewReady', () => provider.isReady()),
        vscode.commands.registerCommand('vscodeTimeline._test.getWebviewLogs', () => [...provider.getWebviewLogs()]),
        vscode.commands.registerCommand(
            'vscodeTimeline._test.dispatchPointer',
            (target: unknown, events: unknown, timeoutMs?: number) => {
                if ((target !== 'main' && target !== 'overview') || !Array.isArray(events)) {
                    return Promise.resolve(false);
                }
                if (!events.every((event) => isTestPointerEvent(event))) {
                    return Promise.resolve(false);
                }
                return provider.dispatchPointer(
                    target,
                    events,
                    typeof timeoutMs === 'number' ? timeoutMs : undefined
                );
            }
        ),
        vscode.commands.registerCommand('vscodeTimeline._test.getStatusBarText', () => statusBar.getText()),
        vscode.commands.registerCommand('vscodeTimeline._test.getMarkedLines', () => markers.getMarkedLines()),
        vscode.commands.registerCommand('vscodeTimeline._test.getSnapshot', () => controller.getSnapshot()),
        vscode.commands.registerCommand('vscodeTimeline._test.setRange', (range: unknown) => {
            if (range === null) {
                controller.clearRange({ origin: 'host', source: 'clear' });
                return true;
            }
            if (!isTimeRange(range)) {
                return false;
            }
            controller.setRange(range, { origin: 'host', source: 'host' });
            return true;
        })
    );

    selectionSync.syncNow();

    return apiHandle.api;
}

export function deactivate(): void {
}
