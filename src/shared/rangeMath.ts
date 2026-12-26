import type { TimeRange, TimelineData, TimelineItem } from './timelineTypes.js';

export const MIN_SPAN_FRACTION = 1e-6;

export function normalizeRange(a: number, b: number): TimeRange {
    return a <= b ? { start: a, end: b } : { start: b, end: a };
}

export function rangeSpan(range: TimeRange): number {
    return Math.max(0, range.end - range.start);
}

export function rangesEqual(a: TimeRange | null, b: TimeRange | null): boolean {
    if (a === null || b === null) {
        return a === b;
    }

    const span = Math.max(rangeSpan(a), rangeSpan(b), Math.abs(a.start), Math.abs(a.end), 1);
    const tolerance = span * 1e-12;
    return (
        Math.abs(a.start - b.start) <= tolerance &&
        Math.abs(a.end - b.end) <= tolerance
    );
}

export function clampTime(time: number, domain: TimeRange): number {
    return Math.min(domain.end, Math.max(domain.start, time));
}

export function clampRangeToDomain(range: TimeRange, domain: TimeRange): TimeRange | null {
    const normalized = normalizeRange(range.start, range.end);
    const start = Math.max(normalized.start, domain.start);
    const end = Math.min(normalized.end, domain.end);
    if (end <= start) {
        return null;
    }

    return { start, end };
}

export function minSelectionSpan(domain: TimeRange): number {
    const span = rangeSpan(domain);
    if (span <= 0) {
        return Number.EPSILON;
    }

    return span * MIN_SPAN_FRACTION;
}

export function getDataDomain(data: Pick<TimelineData, 'items' | 'domain'>): TimeRange {
    if (data.domain && Number.isFinite(data.domain.start) && Number.isFinite(data.domain.end) && data.domain.start < data.domain.end) {
        return normalizeRange(data.domain.start, data.domain.end);
    }

    if (data.items.length === 0) {
        return { start: 0, end: 1 };
    }

    let min = Infinity;
    let max = -Infinity;
    for (const item of data.items) {
        const start = Math.min(item.start, item.end);
        const end = Math.max(item.start, item.end);
        min = Math.min(min, start);
        max = Math.max(max, end);
    }

    if (!Number.isFinite(min) || !Number.isFinite(max)) {
        return { start: 0, end: 1 };
    }

    if (min === max) {
        const padding = Math.max(Math.abs(min) * 0.1, 1e-9);
        return { start: min - padding, end: max + padding };
    }

    return { start: min, end: max };
}

export function itemOverlapsRange(item: TimelineItem, range: TimeRange): boolean {
    const start = Math.min(item.start, item.end);
    const end = Math.max(item.start, item.end);
    return start <= range.end && end >= range.start;
}

export function itemsInRange(items: readonly TimelineItem[], range: TimeRange): TimelineItem[] {
    return items
        .filter((item) => itemOverlapsRange(item, range))
        .slice()
        .sort((left, right) => {
            const startDiff = Math.min(left.start, left.end) - Math.min(right.start, right.end);
            if (startDiff !== 0) {
                return startDiff;
            }

            const endDiff = Math.max(left.start, left.end) - Math.max(right.start, right.end);
            if (endDiff !== 0) {
                return endDiff;
            }

            return left.id.localeCompare(right.id);
        });
}

export function selectedItemIds(items: readonly TimelineItem[], range: TimeRange | null): string[] {
    if (!range) {
        return [];
    }

    return itemsInRange(items, range).map((item) => item.id);
}

export function clampViewport(viewport: TimeRange, domain: TimeRange): TimeRange {
    const domainSpan = rangeSpan(domain);
    if (domainSpan <= 0) {
        return { start: domain.start, end: domain.end };
    }

    if (!Number.isFinite(viewport.start) || !Number.isFinite(viewport.end) || viewport.end <= viewport.start) {
        return { start: domain.start, end: domain.end };
    }

    const viewportSpan = rangeSpan(viewport);
    if (viewportSpan >= domainSpan) {
        return { start: domain.start, end: domain.end };
    }

    const allowedMin = minSelectionSpan(domain);
    const span = Math.max(allowedMin, viewportSpan);
    const maxStart = Math.max(domain.start, domain.end - span);
    const start = Math.min(maxStart, Math.max(domain.start, viewport.start));
    if (start <= domain.start) {
        return { start: domain.start, end: domain.start + span };
    }

    return { start, end: start + span };
}

export function fitDomain(domain: TimeRange): TimeRange {
    const normalized = normalizeRange(domain.start, domain.end);
    if (normalized.end <= normalized.start) {
        return { start: normalized.start, end: normalized.start + 1 };
    }

    return normalized;
}

export function isViewportZoomed(viewport: TimeRange, domain: TimeRange): boolean {
    return !rangesEqual(clampViewport(viewport, domain), fitDomain(domain));
}

export function zoomRangeForItem(item: TimelineItem, domain: TimeRange): TimeRange {
    const normalized = normalizeRange(item.start, item.end);
    if (normalized.end > normalized.start) {
        return normalized;
    }

    const domainSpan = rangeSpan(domain);
    const padding = Math.max(domainSpan * 0.025, minSelectionSpan(domain));
    return {
        start: normalized.start - padding,
        end: normalized.end + padding
    };
}

export function zoomToItem(viewport: TimeRange, item: TimelineItem, domain: TimeRange): TimeRange {
    return zoomToRange(viewport, zoomRangeForItem(item, domain), domain);
}

export function zoomToRange(viewport: TimeRange, range: TimeRange, domain: TimeRange): TimeRange {
    const clampedRange = clampRangeToDomain(range, domain);
    if (!clampedRange) {
        return clampViewport(viewport, domain);
    }

    const allowedMin = minSelectionSpan(domain);
    const span = Math.max(allowedMin, rangeSpan(clampedRange));
    const center = (clampedRange.start + clampedRange.end) / 2;
    let start = center - span / 2;
    let end = center + span / 2;

    if (start < domain.start) {
        start = domain.start;
        end = start + span;
    }
    if (end > domain.end) {
        end = domain.end;
        start = end - span;
    }

    return clampViewport({ start, end }, domain);
}

export function panViewport(viewport: TimeRange, deltaSeconds: number, domain: TimeRange): TimeRange {
    const clamped = clampViewport(viewport, domain);
    const span = rangeSpan(clamped);
    const start = Math.min(domain.end - span, Math.max(domain.start, clamped.start + deltaSeconds));
    return { start, end: start + span };
}

export function zoomViewport(viewport: TimeRange, scaleFactor: number, anchorTime: number, domain: TimeRange): TimeRange {
    const clamped = clampViewport(viewport, domain);
    if (!Number.isFinite(scaleFactor) || scaleFactor <= 0) {
        return clamped;
    }

    const domainSpan = rangeSpan(domain);
    const allowedMin = minSelectionSpan(domain);
    const oldSpan = rangeSpan(clamped);
    const newSpan = Math.min(domainSpan, Math.max(allowedMin, oldSpan * scaleFactor));
    const anchorFraction = Math.min(1, Math.max(0, (anchorTime - clamped.start) / oldSpan));
    let start = anchorTime - anchorFraction * newSpan;
    let end = start + newSpan;

    if (start < domain.start) {
        start = domain.start;
        end = start + newSpan;
    }
    if (end > domain.end) {
        end = domain.end;
        start = end - newSpan;
    }

    return clampViewport({ start, end }, domain);
}

export function slideRange(range: TimeRange, deltaSeconds: number, domain: TimeRange): TimeRange {
    const domainSpan = rangeSpan(domain);
    const width = Math.min(rangeSpan(range), domainSpan);
    if (width >= domainSpan) {
        return { start: domain.start, end: domain.end };
    }

    const start = Math.min(domain.end - width, Math.max(domain.start, range.start + deltaSeconds));
    return { start, end: start + width };
}

export function resizeRange(
    range: TimeRange,
    edge: 'start' | 'end',
    time: number,
    domain: TimeRange
): TimeRange {
    const allowedMin = minSelectionSpan(domain);
    const clamped = clampRangeToDomain(range, domain) ?? {
        start: domain.start,
        end: Math.min(domain.end, domain.start + allowedMin)
    };

    if (edge === 'start') {
        const maxStart = Math.max(domain.start, clamped.end - allowedMin);
        const start = Math.min(maxStart, Math.max(domain.start, time));
        return { start, end: clamped.end };
    }

    const minEnd = Math.min(domain.end, clamped.start + allowedMin);
    const end = Math.max(minEnd, Math.min(domain.end, time));
    return { start: clamped.start, end };
}

export function mapTimeToX(time: number, viewport: TimeRange, x0: number, x1: number): number {
    const span = rangeSpan(viewport);
    if (span <= 0) {
        return x0;
    }

    return x0 + ((time - viewport.start) / span) * (x1 - x0);
}

export function mapXToTime(x: number, viewport: TimeRange, x0: number, x1: number): number {
    if (x1 === x0) {
        return viewport.start;
    }

    const ratio = (x - x0) / (x1 - x0);
    return viewport.start + ratio * rangeSpan(viewport);
}
