import * as vscode from 'vscode';
import { TimelineController } from './timelineController.js';
import { buildStatusTooltip, formatStatusBarText } from '../services/statusText.js';

export class TimelineStatusBar implements vscode.Disposable {
    private readonly controller: TimelineController;
    private readonly item: vscode.StatusBarItem;
    private readonly unsubscribeController: () => void;
    private text = '';

    constructor(controller: TimelineController) {
        this.controller = controller;
        this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
        this.item.name = 'Timeline';
        this.item.command = 'vscodeTimeline.focus';
        this.unsubscribeController = controller.subscribe(() => {
            this.update();
        });
        this.update();
    }

    getText(): string {
        return this.text;
    }

    dispose(): void {
        this.unsubscribeController();
        this.item.dispose();
    }

    private update(): void {
        const snapshot = this.controller.getSnapshot();
        const text = formatStatusBarText(snapshot.data, snapshot.range);
        this.text = text;
        this.item.text = text;
        this.item.tooltip = buildStatusTooltip(snapshot.data, snapshot.range);
        this.item.show();
    }
}
