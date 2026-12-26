import type { TimelineItem } from '../shared/timelineTypes.js';
import { parseTimeString, parseTimeToken } from '../shared/timeMath.js';
import type { ParsedTrace, TraceAdapter, TraceParseContext } from './traceAdapter.js';

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }

    const trimmed = value.trim();
    if (trimmed === '') {
        return null;
    }

    return trimmed;
}

function parseEntries(text: string, context: TraceParseContext): ParsedTrace | null {
    const trimmed = text.trim();
    if (trimmed === '') {
        return null;
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(trimmed);
    } catch {
        return null;
    }

    let entries: unknown[];
    if (Array.isArray(parsed)) {
        entries = parsed;
    } else if (isRecord(parsed) && Array.isArray(parsed.items)) {
        entries = parsed.items;
    } else {
        return null;
    }

    const items: TimelineItem[] = [];
    for (let originalIndex = 0; originalIndex < entries.length; originalIndex += 1) {
        const entry = entries[originalIndex];
        if (!isRecord(entry)) {
            continue;
        }

        const rawStart = nonEmptyString(entry.start);
        if (rawStart === null) {
            continue;
        }
        const startToken = parseTimeToken(rawStart);
        if (startToken === null) {
            continue;
        }
        const parsedStart = parseTimeString(rawStart);
        if (parsedStart === null || !Number.isFinite(parsedStart)) {
            continue;
        }
        let start = parsedStart;
        let end = start;

        const rawEnd = entry.end;
        if (rawEnd !== undefined) {
            if (typeof rawEnd !== 'string') {
                continue;
            }
            const parsedEnd = parseTimeString(rawEnd, startToken.unit);
            if (parsedEnd === null || !Number.isFinite(parsedEnd)) {
                continue;
            }
            end = parsedEnd;
        }

        if (end < start) {
            const previousStart = start;
            start = end;
            end = previousStart;
        }

        const itemNumber = items.length + 1;
        const label = nonEmptyString(entry.label) ?? `Item ${itemNumber}`;
        const lane = nonEmptyString(entry.lane) ?? 'Events';
        const item: TimelineItem = {
            id: `${context.idPrefix ?? 'selection'}:json:${originalIndex}`,
            label,
            lane,
            start,
            end
        };

        const color = nonEmptyString(entry.color);
        if (color !== null) {
            item.color = color;
        }
        if (context.uri !== undefined) {
            item.sourceUri = context.uri;
        }

        items.push(item);
    }

    if (items.length === 0) {
        return null;
    }

    return {
        items,
        matchedLines: items.length
    };
}

export const jsonTraceAdapter: TraceAdapter = {
    id: 'json-items',
    displayName: 'JSON items',
    parse(text: string, context?: TraceParseContext): ParsedTrace | null {
        return parseEntries(text, context ?? {});
    }
};
