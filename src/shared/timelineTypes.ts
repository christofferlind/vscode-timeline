export interface TimeRange {
    start: number;
    end: number;
}

export interface TimelineItem {
    id: string;
    label: string;
    lane: string;
    start: number;
    end: number;
    color?: string;
    category?: string;
    sourceLine?: number;
    sourceUri?: string;
}

export type TimelineSourceKind = 'sample' | 'selection' | 'api' | 'empty';

export interface TimelineData {
    id: string;
    title: string;
    items: TimelineItem[];
    domain?: TimeRange;
    sourceKind: TimelineSourceKind;
    sourceUri?: string;
}

export interface TimelineSnapshot {
    data: TimelineData;
    range: TimeRange | null;
    viewport: TimeRange | null;
    notice: string | null;
}
