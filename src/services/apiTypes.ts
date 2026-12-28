import type * as vscode from 'vscode';
import type {
    TimeRange,
    TimelineData,
    TimelineDataProviderInfo,
    TimelineItem
} from '../shared/timelineTypes.js';
import type { RangeChangeSource } from '../shared/protocol.js';

export interface TimelineSelectionEvent {
    range: TimeRange | null;
    items: TimelineItem[];
    source: RangeChangeSource;
    dataId: string;
    windowChanged: boolean;
}

export interface TimelineDataProviderContext {
    cancellationToken: vscode.CancellationToken;
    log(message: string): void;
}

export interface ContributedTimelineItem {
    id?: string;
    label?: string;
    lane?: string;
    start: number;
    end: number;
    color?: string;
    category?: string;
    sourceLine?: number;
    sourceUri?: string;
}

export interface ContributedTimelineData {
    id?: string;
    title?: string;
    items: ContributedTimelineItem[];
    domain?: TimeRange;
    sourceUri?: string;
}

export interface TimelineDataProvider extends TimelineDataProviderInfo {
    canHandle(resources: readonly vscode.Uri[]): boolean | Promise<boolean>;
    provideData(
        resources: readonly vscode.Uri[],
        context: TimelineDataProviderContext
    ): ContributedTimelineData | Promise<ContributedTimelineData>;
}

export interface ShowResourcesOptions {
    providerId?: string;
    reveal?: boolean; // default true
}

export type ShowResourcesResult =
    | { status: 'shown'; data: TimelineData }
    | { status: 'unhandled' }
    | { status: 'cancelled' }
    | { status: 'error'; message: string };

export interface TimelineApi {
    readonly apiVersion: 1;
    setData(data: TimelineData): void;
    getData(): TimelineData;
    getSelection(): TimeRange | null;
    getSelectedItems(): TimelineItem[];
    setSelection(range: TimeRange | null): boolean;
    clearSelection(): void;
    onDidChangeData(listener: (data: TimelineData) => void): vscode.Disposable;
    onDidChangeSelection(listener: (selection: TimelineSelectionEvent) => void): vscode.Disposable;
    registerDataProvider(provider: TimelineDataProvider): vscode.Disposable;
    getDataProviders(): readonly TimelineDataProviderInfo[];
    onDidChangeDataProviders(
        listener: (providers: readonly TimelineDataProviderInfo[]) => void
    ): vscode.Disposable;
    showResources(
        resources: readonly vscode.Uri[],
        options?: ShowResourcesOptions
    ): Promise<ShowResourcesResult>;
    reveal(): Thenable<void>;
}
