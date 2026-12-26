import * as path from 'node:path';
import * as vscode from 'vscode';
import type { ParsedTrace } from '../adapters/traceAdapter.js';
import { parseSelection } from '../services/traceParser.js';
import type { TimelineData } from '../shared/timelineTypes.js';
import { TimelineController } from './timelineController.js';

export const FOLLOW_EDITOR_SELECTION_SETTING = 'vscodeTimeline.followEditorSelection';

export interface EditorSelectionSyncOptions {
    controller: TimelineController;
    fallbackData: () => TimelineData;
}

function hashSelectionText(text: string): string {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }

    return (hash >>> 0).toString(16);
}

export class EditorSelectionSync implements vscode.Disposable {
    private readonly controller: TimelineController;
    private readonly fallbackData: () => TimelineData;
    private readonly disposables: vscode.Disposable[];

    constructor(options: EditorSelectionSyncOptions) {
        this.controller = options.controller;
        this.fallbackData = options.fallbackData;
        this.disposables = [
            vscode.window.onDidChangeActiveTextEditor(() => {
                this.syncNow();
            }),
            vscode.window.onDidChangeTextEditorSelection((event) => {
                if (event.textEditor === vscode.window.activeTextEditor) {
                    this.syncNow();
                }
            }),
            vscode.workspace.onDidChangeTextDocument((event) => {
                const activeEditor = vscode.window.activeTextEditor;
                if (activeEditor !== undefined && event.document === activeEditor.document) {
                    this.syncNow();
                }
            }),
            vscode.workspace.onDidChangeConfiguration((event) => {
                if (event.affectsConfiguration(FOLLOW_EDITOR_SELECTION_SETTING)) {
                    this.handleConfigurationChange();
                }
            })
        ];
    }

    isEnabled(): boolean {
        const configured = vscode.workspace
            .getConfiguration('vscodeTimeline')
            .get<boolean>('followEditorSelection', true);
        return configured !== false;
    }

    syncNow(): void {
        const current = this.controller.getData();
        if (!this.isEnabled()) {
            this.cleanupEditorState(current);
            return;
        }

        const editor = vscode.window.activeTextEditor;
        if (editor === undefined || editor.selection.isEmpty) {
            this.cleanupEditorState(current);
            return;
        }

        const text = editor.document.getText(editor.selection);
        if (text.trim() === '') {
            this.cleanupEditorState(current);
            return;
        }

        const uri = editor.document.uri.toString();
        const baseLine = editor.selection.start.line + 1;
        let parsed: ParsedTrace | null = null;
        try {
            parsed = parseSelection(text, { uri, baseLine });
        } catch {
            parsed = null;
        }

        if (parsed === null || parsed.items.length === 0) {
            const message = 'No timestamped rows found in the current selection.';
            if (current.sourceKind === 'selection') {
                this.controller.setData(this.fallbackData(), { origin: 'editor', notice: message });
            } else if (current.sourceKind === 'sample' || current.sourceKind === 'empty') {
                this.controller.setNotice(message, { origin: 'editor' });
            }
            return;
        }

        const fileName = editor.document.uri.scheme === 'untitled'
            ? (editor.document.uri.path || 'Untitled')
            : path.basename(editor.document.fileName);
        const dataId = `selection:${uri}:${editor.selection.start.line + 1}-${editor.selection.end.line + 1}:${hashSelectionText(text)}`;
        const data: TimelineData = {
            id: dataId,
            title: `Selection: ${fileName}`,
            items: parsed.items,
            sourceKind: 'selection',
            sourceUri: uri
        };
        const isRedundant = current.sourceKind === 'selection'
            && current.id === dataId
            && current.items.length === parsed.items.length
            && this.controller.getNotice() === null;
        if (isRedundant) {
            return;
        }
        this.controller.setData(data, { origin: 'editor', notice: null });
    }

    dispose(): void {
        for (const disposable of this.disposables) {
            disposable.dispose();
        }
        this.disposables.length = 0;
    }

    private cleanupEditorState(current: TimelineData): void {
        if (current.sourceKind === 'selection') {
            this.controller.setData(this.fallbackData(), { origin: 'editor', notice: null });
            return;
        }
        if (
            (current.sourceKind === 'sample' || current.sourceKind === 'empty')
            && this.controller.getNotice() !== null
        ) {
            this.controller.setNotice(null, { origin: 'editor' });
        }
    }

    private handleConfigurationChange(): void {
        if (!this.isEnabled()) {
            this.cleanupEditorState(this.controller.getData());
            return;
        }
        this.syncNow();
    }
}
