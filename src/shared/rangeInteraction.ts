import type { TimeRange } from './timelineTypes.js';
import {
    clampTime,
    mapTimeToX,
    mapXToTime,
    normalizeRange,
    rangeSpan,
    resizeRange,
    slideRange,
    zoomToRange
} from './rangeMath.js';

export type RangeDragMode = 'draw' | 'slide' | 'resize-start' | 'resize-end';
export type SelectionHit = 'slide' | 'resize-start' | 'resize-end' | null;

export interface RangeDragState {
    mode: RangeDragMode;
    startX: number;
    startTime: number;
    baseRange: TimeRange | null;
}

export interface InteractionGeometry {
    trackX0: number;
    trackX1: number;
}

export const DEFAULT_HANDLE_PX = 6;
export const DEFAULT_DRAW_THRESHOLD_PX = 4;

export function hitTestSelection(
    range: TimeRange | null,
    x: number,
    viewport: TimeRange,
    geometry: InteractionGeometry,
    handlePx = DEFAULT_HANDLE_PX
): SelectionHit {
    if (!range) {
        return null;
    }

    const startX = mapTimeToX(range.start, viewport, geometry.trackX0, geometry.trackX1);
    const endX = mapTimeToX(range.end, viewport, geometry.trackX0, geometry.trackX1);
    const leftX = Math.min(startX, endX);
    const rightX = Math.max(startX, endX);
    const startDistance = Math.abs(x - startX);
    const endDistance = Math.abs(x - endX);

    if (startDistance <= handlePx && startDistance <= endDistance) {
        return 'resize-start';
    }
    if (endDistance <= handlePx) {
        return 'resize-end';
    }
    if (x > leftX && x < rightX) {
        return 'slide';
    }

    return null;
}

export function beginRangeDrag(
    mode: RangeDragMode,
    x: number,
    range: TimeRange | null,
    viewport: TimeRange,
    geometry: InteractionGeometry
): RangeDragState {
    const clampedX = Math.min(geometry.trackX1, Math.max(geometry.trackX0, x));
    const startTime = clampTime(
        mapXToTime(clampedX, viewport, geometry.trackX0, geometry.trackX1),
        viewport
    );

    return {
        mode,
        startX: clampedX,
        startTime,
        baseRange: mode === 'draw' ? null : range
    };
}

export function isClickGesture(
    drag: RangeDragState,
    x: number,
    drawThresholdPx = DEFAULT_DRAW_THRESHOLD_PX
): boolean {
    return drag.mode === 'draw' && Math.abs(x - drag.startX) < drawThresholdPx;
}

export interface DrawCommit {
    range: TimeRange | null;
    zoomViewport: boolean;
}

export function resolveDrawCommit(
    drag: RangeDragState,
    x: number,
    finalRange: TimeRange | null,
    zoomOnDraw: boolean
): DrawCommit {
    if (isClickGesture(drag, x) || finalRange === null) {
        return { range: null, zoomViewport: false };
    }

    return { range: finalRange, zoomViewport: zoomOnDraw };
}

export function resolveDragViewport(
    currentViewport: TimeRange,
    range: TimeRange,
    domain: TimeRange,
    followViewport: boolean
): TimeRange | null {
    if (!followViewport) {
        return null;
    }

    return zoomToRange(currentViewport, range, domain);
}

export function updateRangeDrag(
    drag: RangeDragState,
    x: number,
    viewport: TimeRange,
    geometry: InteractionGeometry,
    domain: TimeRange,
    drawThresholdPx = DEFAULT_DRAW_THRESHOLD_PX
): TimeRange | null {
    if (drag.mode === 'draw') {
        if (isClickGesture(drag, x, drawThresholdPx)) {
            return null;
        }

        const clampedX = Math.min(geometry.trackX1, Math.max(geometry.trackX0, x));
        const currentTime = clampTime(
            mapXToTime(clampedX, viewport, geometry.trackX0, geometry.trackX1),
            domain
        );
        const range = normalizeRange(drag.startTime, currentTime);
        const minSpan = rangeSpan(domain) * 1e-6;
        if (rangeSpan(range) < minSpan) {
            return null;
        }

        return range;
    }

    if (!drag.baseRange) {
        return null;
    }

    const clampedX = Math.min(geometry.trackX1, Math.max(geometry.trackX0, x));
    const currentTime = mapXToTime(clampedX, viewport, geometry.trackX0, geometry.trackX1);

    if (drag.mode === 'slide') {
        const delta = currentTime - drag.startTime;
        return slideRange(drag.baseRange, delta, domain);
    }

    const delta = currentTime - drag.startTime;

    if (drag.mode === 'resize-start') {
        return resizeRange(drag.baseRange, 'start', drag.baseRange.start + delta, domain);
    }

    return resizeRange(drag.baseRange, 'end', drag.baseRange.end + delta, domain);
}
