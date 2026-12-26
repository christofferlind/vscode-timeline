import type { TimelineItem } from '../shared/timelineTypes.js';

function resolveNonEmpty(value: string | undefined): string | null {
    if (typeof value !== 'string' || value.trim() === '') {
        return null;
    }

    return value;
}

export function collectMarkedLines(
    items: readonly TimelineItem[],
    fallbackUri?: string
): Map<string, number[]> {
    const grouped = new Map<string, Set<number>>();
    for (const item of items) {
        const line = item.sourceLine;
        if (typeof line !== 'number' || !Number.isFinite(line) || line < 1) {
            continue;
        }

        const uri = resolveNonEmpty(item.sourceUri) ?? resolveNonEmpty(fallbackUri);
        if (uri === null) {
            continue;
        }

        let lines = grouped.get(uri);
        if (lines === undefined) {
            lines = new Set<number>();
            grouped.set(uri, lines);
        }
        lines.add(line);
    }

    const result = new Map<string, number[]>();
    for (const [uri, lines] of grouped) {
        result.set(uri, Array.from(lines).sort((left, right) => left - right));
    }

    return result;
}
