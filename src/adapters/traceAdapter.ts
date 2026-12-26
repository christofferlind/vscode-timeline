import type { TimelineItem } from '../shared/timelineTypes.js';

export interface TraceParseContext {
    uri?: string;
    baseLine?: number;
    idPrefix?: string;
}

export interface ParsedTrace {
    items: TimelineItem[];
    matchedLines: number;
}

export interface TraceAdapter {
    readonly id: string;
    readonly displayName: string;
    parse(text: string, context?: TraceParseContext): ParsedTrace | null;
}
