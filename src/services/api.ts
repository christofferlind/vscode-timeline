import * as vscode from 'vscode';
import type { TimeRange, TimelineData, TimelineItem } from '../shared/timelineTypes.js';
import type { RangeChangeSource } from '../shared/protocol.js';
import { TimelineController } from '../timeline/timelineController.js';
import { normalizeTimelineData } from './dataValidation.js';

export interface TimelineSelectionEvent {
    range: TimeRange | null;
    items: TimelineItem[];
    source: RangeChangeSource;
}

export interface TimelineApi {
    setData(data: TimelineData): void;
    getData(): TimelineData;
    getSelection(): TimeRange | null;
    getSelectedItems(): TimelineItem[];
    clearSelection(): void;
    onDidChangeData(listener: (data: TimelineData) => void): vscode.Disposable;
    onDidChangeSelection(listener: (selection: TimelineSelectionEvent) => void): vscode.Disposable;
    reveal(): Thenable<void>;
}

export interface CreateTimelineApiOptions {
    controller: TimelineController;
    reveal: () => Thenable<void>;
}

export interface TimelineApiHandle {
    api: TimelineApi;
    dispose(): void;
}

export function createTimelineApi(options: CreateTimelineApiOptions): TimelineApiHandle {
    const { controller } = options;
    const dataEmitter = new vscode.EventEmitter<TimelineData>();
    const selectionEmitter = new vscode.EventEmitter<TimelineSelectionEvent>();
    const unsubscribe = controller.subscribe((event) => {
        if (event.dataChanged) {
            dataEmitter.fire(event.snapshot.data);
        }
        if (event.dataChanged || event.rangeChanged) {
            selectionEmitter.fire({
                range: event.snapshot.range,
                items: controller.getSelectedItems(),
                source: event.source
            });
        }
    });

    const api: TimelineApi = {
        setData(data: TimelineData): void {
            const normalized = normalizeTimelineData(
                { ...data, sourceKind: 'api' },
                { sourceKind: 'api', title: 'Timeline API' }
            );
            controller.setData(normalized, { origin: 'api', notice: null });
        },
        getData(): TimelineData {
            return controller.getData();
        },
        getSelection(): TimeRange | null {
            return controller.getRange();
        },
        getSelectedItems(): TimelineItem[] {
            return controller.getSelectedItems();
        },
        clearSelection(): void {
            controller.clearRange({ origin: 'api', source: 'clear' });
        },
        onDidChangeData(listener: (data: TimelineData) => void): vscode.Disposable {
            return dataEmitter.event(listener);
        },
        onDidChangeSelection(listener: (selection: TimelineSelectionEvent) => void): vscode.Disposable {
            return selectionEmitter.event(listener);
        },
        reveal(): Thenable<void> {
            return options.reveal();
        }
    };

    return {
        api,
        dispose(): void {
            unsubscribe();
            dataEmitter.dispose();
            selectionEmitter.dispose();
        }
    };
}
