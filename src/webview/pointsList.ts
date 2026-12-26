import type { TimelineItem, TimeRange, TimelineData } from '../shared/timelineTypes.js';
import { itemsInRange } from '../shared/rangeMath.js';
import { formatTimeRange } from '../shared/timeMath.js';
import { buildPointWebviewContext } from '../shared/webviewContext.js';
import { colorForLane } from './theme.js';

export interface PointsListElements {
    header: HTMLElement;
    list: HTMLElement;
}

export interface PointsListState {
    range: TimeRange | null;
    viewport: TimeRange;
    domain: TimeRange;
}

function sortItems(items: readonly TimelineItem[]): TimelineItem[] {
    return items.slice().sort((left, right) => {
        if (left.start !== right.start) {
            return left.start - right.start;
        }

        return left.id.localeCompare(right.id);
    });
}

function appendEmptyMessage(list: HTMLElement, message: string): void {
    const item = document.createElement('li');
    item.className = 'points-empty';
    item.textContent = message;
    list.append(item);
}

function canRevealItem(item: TimelineItem, dataSourceUri: string | undefined): boolean {
    const uri = item.sourceUri ?? dataSourceUri;
    return (
        uri !== undefined &&
        typeof item.sourceLine === 'number' &&
        Number.isInteger(item.sourceLine) &&
        item.sourceLine >= 1
    );
}

function createRow(
    item: TimelineItem,
    data: TimelineData,
    state: PointsListState,
    onItemActivated: (id: string) => void
): HTMLLIElement {
    const min = Math.min(item.start, item.end);
    const max = Math.max(item.start, item.end);
    const rangeText = formatTimeRange(min, max);

    const entry = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'point-row';
    button.setAttribute('data-item-id', item.id);
    button.title = `${item.label} · ${item.lane} · ${rangeText}`;
    button.dataset.vscodeContext = JSON.stringify(
        buildPointWebviewContext(
            item.id,
            canRevealItem(item, data.sourceUri),
            state.range,
            state.viewport,
            state.domain
        )
    );

    const swatch = document.createElement('span');
    swatch.className = 'point-swatch';
    swatch.style.backgroundColor = item.color ?? colorForLane(item.lane);

    const body = document.createElement('span');
    body.className = 'point-body';

    const label = document.createElement('span');
    label.className = 'point-label';
    label.textContent = item.label;

    const meta = document.createElement('span');
    meta.className = 'point-meta';
    meta.textContent = `${item.lane} · ${rangeText}`;

    body.append(label, meta);

    if (
        typeof item.sourceLine === 'number' &&
        Number.isFinite(item.sourceLine) &&
        item.sourceLine >= 1
    ) {
        const line = document.createElement('span');
        line.className = 'point-line';
        line.textContent = `L${item.sourceLine}`;
        body.append(line);
    }

    button.append(swatch, body);
    button.addEventListener('click', () => onItemActivated(item.id));
    entry.append(button);
    return entry;
}

export function renderPointsList(
    elements: PointsListElements,
    data: TimelineData,
    state: PointsListState,
    onItemActivated: (id: string) => void
): void {
    elements.list.replaceChildren();

    const matching = state.range ? itemsInRange(data.items, state.range) : sortItems(data.items);
    if (state.range) {
        elements.header.textContent = `Points in range (${matching.length} / ${data.items.length})`;
    } else {
        elements.header.textContent = `All points (${data.items.length})`;
    }

    if (state.range && matching.length === 0) {
        appendEmptyMessage(elements.list, 'No data points in the selected range.');
        return;
    }

    if (data.items.length === 0) {
        appendEmptyMessage(elements.list, 'No timeline data.');
        return;
    }

    for (const item of matching) {
        elements.list.append(createRow(item, data, state, onItemActivated));
    }
}
