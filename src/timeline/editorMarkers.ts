import * as vscode from 'vscode';
import { TimelineController } from './timelineController.js';
import { collectMarkedLines } from '../services/markerLines.js';

export class EditorMarkerService implements vscode.Disposable {
    private readonly controller: TimelineController;
    private readonly decorationType: vscode.TextEditorDecorationType;
    private readonly unsubscribeController: () => void;
    private readonly visibleEditorsListener: vscode.Disposable;
    private markedLines: number[] = [];

    constructor(controller: TimelineController) {
        this.controller = controller;
        this.decorationType = vscode.window.createTextEditorDecorationType({
            isWholeLine: true,
            backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
            overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.findMatchForeground'),
            overviewRulerLane: vscode.OverviewRulerLane.Full
        });
        this.unsubscribeController = controller.subscribe(() => {
            this.update();
        });
        this.visibleEditorsListener = vscode.window.onDidChangeVisibleTextEditors(() => {
            this.update();
        });
        this.update();
    }

    getMarkedLines(): number[] {
        return [...this.markedLines];
    }

    dispose(): void {
        for (const editor of vscode.window.visibleTextEditors) {
            editor.setDecorations(this.decorationType, []);
        }
        this.decorationType.dispose();
        this.unsubscribeController();
        this.visibleEditorsListener.dispose();
        this.markedLines = [];
    }

    private update(): void {
        const snapshot = this.controller.getSnapshot();
        const grouped = snapshot.range === null
            ? new Map<string, number[]>()
            : collectMarkedLines(this.controller.getSelectedItems(), snapshot.data.sourceUri);
        const marked = new Set<number>();
        for (const lines of grouped.values()) {
            for (const line of lines) {
                marked.add(line);
            }
        }
        this.markedLines = Array.from(marked).sort((left, right) => left - right);
        for (const editor of vscode.window.visibleTextEditors) {
            const uriString = editor.document.uri.toString();
            const lines = grouped.get(uriString) ?? [];
            const ranges = this.buildRanges(editor.document, lines);
            editor.setDecorations(this.decorationType, ranges);
        }
    }

    private buildRanges(document: vscode.TextDocument, lines: readonly number[]): vscode.Range[] {
        const ranges: vscode.Range[] = [];
        for (const line of lines) {
            if (!Number.isInteger(line) || line < 1 || line > document.lineCount) {
                continue;
            }

            const lineIndex = line - 1;
            ranges.push(new vscode.Range(
                lineIndex,
                0,
                lineIndex,
                document.lineAt(lineIndex).text.length
            ));
        }

        ranges.sort((left, right) => left.start.line - right.start.line);
        return ranges;
    }
}
