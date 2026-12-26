import * as fs from 'node:fs';
import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import type { HostToWebviewMessage, TestPointerEvent, WebviewTestState } from '../shared/protocol.js';
import { isWebviewToHostMessage } from '../shared/protocol.js';
import { TimelineController } from './timelineController.js';
import type { TimelineChangeEvent } from './timelineController.js';

export interface TimelineViewProviderOptions {
    extensionUri: vscode.Uri;
    controller: TimelineController;
    outputChannel: vscode.OutputChannel;
    onItemActivated?: (itemId: string) => void;
}

interface PendingTestRequest {
    resolve: (state: WebviewTestState | null) => void;
    timer: ReturnType<typeof setTimeout>;
}

interface PendingPointerRequest {
    resolve: (ok: boolean) => void;
    timer: ReturnType<typeof setTimeout>;
}

export function buildTimelineHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
    const htmlUri = vscode.Uri.joinPath(extensionUri, 'resources', 'timeline.html');
    const template = fs.readFileSync(htmlUri.fsPath, 'utf8');
    const nonce = crypto.randomBytes(16).toString('hex');
    const scriptUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'out', 'webview', 'webview', 'main.js')
    ).toString();
    const styleUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'resources', 'timeline.css')
    ).toString();

    return template
        .replaceAll('{{cspSource}}', webview.cspSource)
        .replaceAll('{{nonce}}', nonce)
        .replaceAll('{{scriptUri}}', scriptUri)
        .replaceAll('{{styleUri}}', styleUri);
}

export class TimelineViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
    static readonly viewType = 'vscodeTimeline.timelineView';

    private readonly options: TimelineViewProviderOptions;
    private readonly unsubscribeController: () => void;
    private readonly disposables: vscode.Disposable[] = [];
    private readonly pendingTestRequests = new Map<string, PendingTestRequest>();
    private readonly pendingPointerRequests = new Map<string, PendingPointerRequest>();
    private readonly webviewLogs: string[] = [];
    private view: vscode.WebviewView | null = null;
    private ready = false;
    private testRequestCounter = 0;

    constructor(options: TimelineViewProviderOptions) {
        this.options = options;
        this.unsubscribeController = options.controller.subscribe((event) => {
            this.handleControllerChange(event);
        });
    }

    resolveWebviewView(
        webviewView: vscode.WebviewView,
        _context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken
    ): void {
        this.releaseViewDisposables();
        const webview = webviewView.webview;
        webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.options.extensionUri, 'out', 'webview'),
                vscode.Uri.joinPath(this.options.extensionUri, 'resources')
            ]
        };
        webview.html = buildTimelineHtml(webview, this.options.extensionUri);
        this.view = webviewView;
        this.ready = false;

        const messageListener = webview.onDidReceiveMessage((message: unknown) => {
            this.handleWebviewMessage(message);
        });
        const disposeListener = webviewView.onDidDispose(() => {
            if (this.view === webviewView) {
                this.ready = false;
                this.view = null;
                this.releaseViewDisposables();
            }
        });
        this.disposables.push(messageListener, disposeListener);
    }

    postMessage(message: HostToWebviewMessage): boolean {
        if (this.view === null || !this.ready) {
            return false;
        }

        const result = this.view.webview.postMessage(message);
        void Promise.resolve(result).then(undefined, () => {
            /* ignore rejected postMessage */
        });
        return true;
    }

    isReady(): boolean {
        return this.view !== null && this.ready;
    }

    async waitUntilReady(timeoutMs = 3000): Promise<boolean> {
        if (this.isReady()) {
            return true;
        }

        const deadline = Date.now() + Math.max(0, timeoutMs);
        while (Date.now() < deadline) {
            await new Promise<void>((resolve) => {
                setTimeout(resolve, 25);
            });
            if (this.isReady()) {
                return true;
            }
        }

        return this.isReady();
    }

    getWebviewLogs(): readonly string[] {
        return this.webviewLogs.slice();
    }

    requestWebviewState(timeoutMs = 2000): Promise<WebviewTestState | null> {
        if (!this.isReady()) {
            return Promise.resolve(null);
        }

        const requestId = `test-${++this.testRequestCounter}`;
        return new Promise<WebviewTestState | null>((resolve) => {
            const timer = setTimeout(() => {
                this.pendingTestRequests.delete(requestId);
                resolve(null);
            }, Math.max(0, timeoutMs));
            this.pendingTestRequests.set(requestId, { resolve, timer });
            if (!this.postMessage({ type: 'testRequestState', requestId })) {
                clearTimeout(timer);
                this.pendingTestRequests.delete(requestId);
                resolve(null);
            }
        });
    }

    dispatchPointer(
        target: 'main' | 'overview',
        events: TestPointerEvent[],
        timeoutMs = 2000
    ): Promise<boolean> {
        if (!this.isReady()) {
            return Promise.resolve(false);
        }

        const requestId = `pointer-${++this.testRequestCounter}`;
        return new Promise<boolean>((resolve) => {
            const timer = setTimeout(() => {
                this.pendingPointerRequests.delete(requestId);
                resolve(false);
            }, Math.max(0, timeoutMs));
            this.pendingPointerRequests.set(requestId, { resolve, timer });
            if (!this.postMessage({ type: 'testPointer', requestId, target, events })) {
                clearTimeout(timer);
                this.pendingPointerRequests.delete(requestId);
                resolve(false);
            }
        });
    }

    dispose(): void {
        this.unsubscribeController();
        this.releaseViewDisposables();
        for (const pending of this.pendingTestRequests.values()) {
            clearTimeout(pending.timer);
            pending.resolve(null);
        }
        this.pendingTestRequests.clear();
        for (const pending of this.pendingPointerRequests.values()) {
            clearTimeout(pending.timer);
            pending.resolve(false);
        }
        this.pendingPointerRequests.clear();
        this.ready = false;
        this.view = null;
    }

    private releaseViewDisposables(): void {
        for (const disposable of this.disposables.splice(0)) {
            disposable.dispose();
        }
    }

    private handleWebviewMessage(raw: unknown): void {
        if (!isWebviewToHostMessage(raw)) {
            return;
        }

        switch (raw.type) {
            case 'ready':
                this.ready = true;
                this.postMessage({ type: 'hydrate', snapshot: this.options.controller.getSnapshot() });
                return;
            case 'rangeChanged':
                this.options.controller.setRange(raw.range, {
                    origin: 'webview',
                    source: raw.source
                });
                return;
            case 'viewportChanged':
                this.options.controller.setViewport(raw.viewport, { origin: 'webview' });
                return;
            case 'itemActivated':
                this.options.onItemActivated?.(raw.id);
                return;
            case 'webviewLog': {
                const line = `[webview:${raw.level}] ${raw.message}`;
                this.webviewLogs.push(line);
                this.options.outputChannel.appendLine(line);
                return;
            }
            case 'testState':
                this.resolveTestRequest(raw.requestId, raw.state as unknown as WebviewTestState);
                return;
            case 'testPointerResult':
                this.resolvePointerRequest(raw.requestId, raw.ok);
                return;
            default:
                return;
        }
    }

    private handleControllerChange(event: TimelineChangeEvent): void {
        if (this.view === null || !this.ready) {
            return;
        }

        switch (event.reason) {
            case 'data':
                this.postMessage({
                    type: 'setData',
                    data: event.snapshot.data,
                    range: event.snapshot.range,
                    notice: event.snapshot.notice
                });
                return;
            case 'range':
                if (event.origin !== 'webview') {
                    this.postMessage({ type: 'setRange', range: event.snapshot.range });
                }
                return;
            case 'viewport':
                if (event.origin !== 'webview') {
                    this.postMessage({ type: 'setViewport', viewport: event.snapshot.viewport });
                }
                return;
            case 'notice':
                if (event.origin !== 'webview') {
                    this.postMessage({ type: 'setNotice', notice: event.snapshot.notice });
                }
                return;
            default:
                return;
        }
    }

    private resolveTestRequest(requestId: string, state: WebviewTestState): void {
        const pending = this.pendingTestRequests.get(requestId);
        if (pending === undefined) {
            return;
        }

        clearTimeout(pending.timer);
        this.pendingTestRequests.delete(requestId);
        pending.resolve(state);
    }

    private resolvePointerRequest(requestId: string, ok: boolean): void {
        const pending = this.pendingPointerRequests.get(requestId);
        if (pending === undefined) {
            return;
        }

        clearTimeout(pending.timer);
        this.pendingPointerRequests.delete(requestId);
        pending.resolve(ok);
    }
}
