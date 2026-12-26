import type { TimelineItem } from '../shared/timelineTypes.js';
import type { TimeUnit } from '../shared/timeMath.js';
import { parseTimeString } from '../shared/timeMath.js';
import type { ParsedTrace, TraceAdapter, TraceParseContext } from './traceAdapter.js';

interface RawTimeToken {
    numberText: string;
    unit: TimeUnit | null;
    rest: string;
}

const NUMBER_SOURCE = '[+-]?(?:\\d+(?:\\.(?!\\.)\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const UNIT_SOURCE = 'ns|us|µs|μs|ms|s';
const TIME_TOKEN_PATTERN = new RegExp(
    `^(${NUMBER_SOURCE})(?:\\s*(${UNIT_SOURCE})(?![A-Za-z0-9_]))?`,
    'i'
);
const BULLET_PATTERN = /^[-*•>]\s+/;
const LANE_PREFIX_PATTERN = /^\[([^\]]+)\]\s*/;
const RANGE_SEPARATOR_PATTERN = /^(?:\s*(?:[-–—]|\.\.)\s*|\s+to\s+)/i;
const LABEL_PREFIX_PATTERN = /^\s*[:|]?\s*/;
const LABEL_LANE_PATTERN = /^\[([^\]]*)\]\s*(.*)$/;

function normalizeUnit(rawUnit: string | undefined): TimeUnit | null {
    if (rawUnit === undefined) {
        return null;
    }

    const normalized = rawUnit.toLowerCase();
    if (normalized === 'us' || normalized === 'µs' || normalized === 'μs') {
        return 'µs';
    }
    if (normalized === 'ns' || normalized === 'ms' || normalized === 's') {
        return normalized;
    }

    return null;
}

function isTimeLikeStart(text: string): boolean {
    return /^(?:\d|\.|[+-](?:\d|\.\d))/.test(text);
}

function readTimeToken(text: string): RawTimeToken | null {
    const match = TIME_TOKEN_PATTERN.exec(text);
    if (!match) {
        return null;
    }

    return {
        numberText: match[1],
        unit: normalizeUnit(match[2]),
        rest: text.slice(match[0].length)
    };
}

function stripLabelPrefix(text: string): string {
    return text.replace(LABEL_PREFIX_PATTERN, '');
}

function parseLine(
    sourceText: string,
    context: TraceParseContext,
    sourceLine: number,
    itemIndex: number
): TimelineItem | null {
    let line = sourceText.trim();
    if (line === '' || line.startsWith('//') || line.startsWith('#')) {
        return null;
    }

    const bulletMatch = BULLET_PATTERN.exec(line);
    if (bulletMatch) {
        const withoutBullet = line.slice(bulletMatch[0].length);
        if (isTimeLikeStart(withoutBullet)) {
            line = withoutBullet;
        }
    }

    let leadingLane: string | null = null;
    const lanePrefixMatch = LANE_PREFIX_PATTERN.exec(line);
    if (lanePrefixMatch) {
        const withoutLane = line.slice(lanePrefixMatch[0].length);
        if (isTimeLikeStart(withoutLane)) {
            const laneName = lanePrefixMatch[1].trim();
            if (laneName !== '') {
                leadingLane = laneName;
                line = withoutLane;
            }
        }
    }

    const first = readTimeToken(line);
    if (!first) {
        return null;
    }

    let second: RawTimeToken | null = null;
    let labelText = first.rest;
    const separatorMatch = RANGE_SEPARATOR_PATTERN.exec(first.rest);
    if (separatorMatch) {
        const afterSeparator = first.rest.slice(separatorMatch[0].length);
        const secondRead = readTimeToken(afterSeparator);
        if (secondRead) {
            second = secondRead;
            labelText = second.rest;
        }
    }

    const startUnit = first.unit ?? second?.unit ?? null;
    if (startUnit === null) {
        return null;
    }
    const endUnit = second ? (second.unit ?? first.unit ?? startUnit) : startUnit;

    const parsedStart = parseTimeString(first.numberText, startUnit);
    if (parsedStart === null || !Number.isFinite(parsedStart)) {
        return null;
    }
    let start = parsedStart;
    let end = start;
    if (second !== null) {
        const parsedEnd = parseTimeString(second.numberText, endUnit);
        if (parsedEnd === null || !Number.isFinite(parsedEnd)) {
            return null;
        }
        end = parsedEnd;
    }

    if (end < start) {
        const previousStart = start;
        start = end;
        end = previousStart;
    }

    let label = stripLabelPrefix(labelText);
    if (label === '') {
        label = `Event ${itemIndex}`;
    }

    let lane = leadingLane ?? 'Events';
    const labelLaneMatch = LABEL_LANE_PATTERN.exec(label);
    if (labelLaneMatch) {
        const labelLane = labelLaneMatch[1].trim();
        if (labelLane !== '') {
            lane = labelLane;
            label = labelLaneMatch[2].trim();
            if (label === '') {
                label = `Event ${itemIndex}`;
            }
        }
    }

    const idPrefix = context.idPrefix ?? 'selection';
    const item: TimelineItem = {
        id: `${idPrefix}:${sourceLine}`,
        label,
        lane,
        start,
        end,
        sourceLine
    };
    if (context.uri !== undefined) {
        item.sourceUri = context.uri;
    }

    return item;
}

export const lineTraceAdapter: TraceAdapter = {
    id: 'time-lines',
    displayName: 'Timestamp lines',
    parse(text: string, context?: TraceParseContext): ParsedTrace | null {
        const activeContext = context ?? {};
        const baseLine = activeContext.baseLine ?? 1;
        const lines = text.split(/\r?\n/);
        const items: TimelineItem[] = [];

        for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
            const sourceLine = baseLine + lineIndex;
            const item = parseLine(lines[lineIndex], activeContext, sourceLine, items.length + 1);
            if (item) {
                items.push(item);
            }
        }

        if (items.length === 0) {
            return null;
        }

        return {
            items,
            matchedLines: items.length
        };
    }
};
