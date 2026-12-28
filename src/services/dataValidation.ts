import type {
    TimeRange,
    TimelineData,
    TimelineDataProviderInfo,
    TimelineItem,
    TimelineSourceKind
} from '../shared/timelineTypes.js';

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isSourceKind(value: unknown): value is TimelineSourceKind {
    return (
        value === 'sample' ||
        value === 'selection' ||
        value === 'api' ||
        value === 'empty' ||
        value === 'provider'
    );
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

function dedupeId(baseId: string, usedIds: Set<string>): string {
    if (!usedIds.has(baseId)) {
        usedIds.add(baseId);
        return baseId;
    }

    let suffix = 2;
    let candidate = `${baseId}-${suffix}`;
    while (usedIds.has(candidate)) {
        suffix += 1;
        candidate = `${baseId}-${suffix}`;
    }
    usedIds.add(candidate);
    return candidate;
}

function resolveDomain(value: unknown): TimeRange | undefined {
    if (!isRecord(value)) {
        return undefined;
    }

    const { start, end } = value;
    if (!isFiniteNumber(start) || !isFiniteNumber(end) || start >= end) {
        return undefined;
    }

    return { start, end };
}

function resolveProviderInfo(value: unknown): TimelineDataProviderInfo | undefined {
    if (!isRecord(value)) {
        return undefined;
    }

    const id = nonEmptyString(value.id);
    const displayName = nonEmptyString(value.displayName);
    if (id === null || displayName === null) {
        return undefined;
    }

    return { id, displayName };
}

export function normalizeTimelineData(
    input: unknown,
    defaults?: {
        sourceKind?: TimelineSourceKind;
        title?: string;
        sourceUri?: string;
        provider?: TimelineDataProviderInfo;
    }
): TimelineData {
    const rawInput: unknown = input;
    const record = isRecord(rawInput) ? rawInput : {};
    const rawDefaults: unknown = defaults;
    const defaultRecord = isRecord(rawDefaults) ? rawDefaults : {};

    const title = nonEmptyString(record.title) ?? nonEmptyString(defaultRecord.title) ?? 'Timeline';
    let sourceKind: TimelineSourceKind = 'api';
    if (isSourceKind(record.sourceKind)) {
        sourceKind = record.sourceKind;
    } else if (isSourceKind(defaultRecord.sourceKind)) {
        sourceKind = defaultRecord.sourceKind;
    }
    const id = nonEmptyString(record.id) ?? 'timeline-data';
    const sourceUri = nonEmptyString(record.sourceUri) ?? nonEmptyString(defaultRecord.sourceUri) ?? undefined;
    const domain = resolveDomain(record.domain);
    const provider = sourceKind === 'provider'
        ? resolveProviderInfo(record.provider) ?? resolveProviderInfo(defaultRecord.provider)
        : undefined;

    const rawItems: unknown = record.items;
    const entries = Array.isArray(rawItems) ? rawItems : [];
    const items: TimelineItem[] = [];
    const usedIds = new Set<string>();

    for (const entry of entries) {
        if (!isRecord(entry)) {
            continue;
        }

        const rawStart = entry.start;
        const rawEnd = entry.end;
        if (!isFiniteNumber(rawStart) || !isFiniteNumber(rawEnd)) {
            continue;
        }

        let start = rawStart;
        let end = rawEnd;
        if (end < start) {
            const previousStart = start;
            start = end;
            end = previousStart;
        }

        const n = items.length + 1;
        const itemId = dedupeId(nonEmptyString(entry.id) ?? `${id}:${n}`, usedIds);
        const item: TimelineItem = {
            id: itemId,
            label: nonEmptyString(entry.label) ?? `Item ${n}`,
            lane: nonEmptyString(entry.lane) ?? 'Events',
            start,
            end
        };

        const color = nonEmptyString(entry.color);
        if (color !== null) {
            item.color = color;
        }
        const category = nonEmptyString(entry.category);
        if (category !== null) {
            item.category = category;
        }
        const itemSourceUri = nonEmptyString(entry.sourceUri);
        if (itemSourceUri !== null) {
            item.sourceUri = itemSourceUri;
        }
        if (isFiniteNumber(entry.sourceLine) && Number.isInteger(entry.sourceLine) && entry.sourceLine >= 1) {
            item.sourceLine = entry.sourceLine;
        }

        items.push(item);
    }

    const normalized: TimelineData = {
        id,
        title,
        items,
        sourceKind
    };
    if (domain !== undefined) {
        normalized.domain = domain;
    }
    if (sourceUri !== undefined) {
        normalized.sourceUri = sourceUri;
    }
    if (provider !== undefined) {
        normalized.provider = provider;
    }

    return normalized;
}
