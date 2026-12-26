import * as assert from 'assert';
import * as vscode from 'vscode';
import type { TimelineApi } from '../../services/api.js';
import type { TimelineData, TimeRange } from '../../shared/timelineTypes.js';
import type { TestPointerEvent, WebviewTestState } from '../../shared/protocol.js';

const EXTENSION_ID = 'local.vscode-timeline';

export const MAIN_PADDING = 12;
export const OVERVIEW_PADDING = 8;
export const TRACE_CONTENT = [
    '// Trace excerpt',
    '600 ns - 720 ns [High Level] Item 5',
    '760ns to 790ns [Low Level] Item 2',
    '900 ns [Low Level] Point 3',
    '',
    'plain text without timestamps'
].join('\n');

export interface Snapshot {
    data: TimelineData;
    range: TimeRange | null;
    viewport: TimeRange | null;
    notice: string | null;
}

export async function getApi(): Promise<TimelineApi> {
    const extension = vscode.extensions.getExtension<TimelineApi>(EXTENSION_ID);
    assert.ok(extension, 'Timeline extension should be installed');
    return extension.activate();
}

export function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitFor(
    predicate: () => boolean | Promise<boolean>,
    timeoutMs = 5000,
    label = 'condition'
): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (await predicate()) {
            return;
        }
        await delay(25);
    }
    assert.fail(`Timed out waiting for ${label}`);
}

export async function invoke<T>(command: string, ...args: unknown[]): Promise<T> {
    return vscode.commands.executeCommand<T>(command, ...args);
}

export async function getWebviewState(timeoutMs = 3000): Promise<WebviewTestState> {
    const state = await invoke<WebviewTestState | null>('vscodeTimeline._test.getWebviewState', timeoutMs);
    assert.ok(state, 'webview state should be available');
    return state;
}

export async function getSnapshot(): Promise<Snapshot> {
    return invoke<Snapshot>('vscodeTimeline._test.getSnapshot');
}

export async function setFollowEditorSelection(enabled: boolean): Promise<void> {
    await vscode.workspace
        .getConfiguration('vscodeTimeline')
        .update('followEditorSelection', enabled, vscode.ConfigurationTarget.Global);
}

export function approxRange(actual: TimeRange | null, expected: TimeRange, tolerance = 1e-9): void {
    assert.ok(actual, 'expected a range');
    assert.ok(
        Math.abs(actual.start - expected.start) <= tolerance,
        `range start ${actual.start} should be ~${expected.start}`
    );
    assert.ok(
        Math.abs(actual.end - expected.end) <= tolerance,
        `range end ${actual.end} should be ~${expected.end}`
    );
}

export function span(range: TimeRange): number {
    return range.end - range.start;
}

export function timeToX(time: number, viewport: TimeRange, width: number, padding: number): number {
    return padding + ((time - viewport.start) / span(viewport)) * (width - padding * 2);
}

export async function dispatchPointer(target: 'main' | 'overview', events: TestPointerEvent[]): Promise<void> {
    const ok = await invoke<boolean>('vscodeTimeline._test.dispatchPointer', target, events);
    assert.strictEqual(ok, true, 'pointer dispatch should succeed');
}

export async function openTraceDocument(lines: [number, number] | null): Promise<vscode.TextEditor> {
    const document = await vscode.workspace.openTextDocument({
        language: 'plaintext',
        content: TRACE_CONTENT
    });
    const editor = await vscode.window.showTextDocument(document, {
        preview: false,
        preserveFocus: false
    });
    if (lines === null) {
        editor.selection = new vscode.Selection(0, 0, 0, 0);
        return editor;
    }

    const [startLine, endLine] = lines;
    const endCharacter = document.lineAt(endLine).text.length;
    editor.selection = new vscode.Selection(startLine, 0, endLine, endCharacter);
    return editor;
}

export function selectLines(editor: vscode.TextEditor, startLine: number, endLine: number): void {
    const endCharacter = editor.document.lineAt(endLine).text.length;
    editor.selection = new vscode.Selection(startLine, 0, endLine, endCharacter);
}
