import type { TimeRange, TimelineData } from '../shared/timelineTypes.js';
import { itemsInRange } from '../shared/rangeMath.js';
import { formatTimeRange } from '../shared/timeMath.js';

function formatPointCount(count: number): string {
    return `${count} ${count === 1 ? 'point' : 'points'}`;
}

export function formatStatusBarText(data: TimelineData, range: TimeRange | null): string {
    const total = data.items.length;
    if (range === null) {
        return `$(symbol-event) Timeline: ${formatPointCount(total)}`;
    }

    const count = itemsInRange(data.items, range).length;
    return `$(symbol-event) Timeline: ${count} of ${formatPointCount(total)} · ${formatTimeRange(range.start, range.end)}`;
}

export function formatDataSubtitle(data: TimelineData): string {
    switch (data.sourceKind) {
        case 'sample':
            return 'Sample trace';
        case 'selection':
            return 'Editor selection';
        case 'api':
            return 'Extension API';
        case 'empty':
            return 'No data';
        default:
            return 'Timeline';
    }
}

export function buildStatusTooltip(data: TimelineData, range: TimeRange | null): string {
    const total = data.items.length;
    const lines = [
        data.title,
        formatDataSubtitle(data),
        formatPointCount(total)
    ];
    if (range !== null) {
        const count = itemsInRange(data.items, range).length;
        lines.push(`${count} selected · ${formatTimeRange(range.start, range.end)}`);
    }
    lines.push('Click to focus the Timeline view.');
    return lines.join('\n');
}
