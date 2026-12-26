import type { TimeRange } from '../shared/timelineTypes.js';
import type { RangeChangeSource } from '../shared/protocol.js';
import type { CanvasGeometry } from './geometry.js';
import type { RangeDragState } from '../shared/rangeInteraction.js';
import {
    beginRangeDrag,
    hitTestSelection,
    resolveDragViewport,
    resolveDrawCommit,
    updateRangeDrag
} from '../shared/rangeInteraction.js';
import {
    mapXToTime,
    panViewport,
    rangesEqual,
    rangeSpan,
    zoomViewport
} from '../shared/rangeMath.js';
import { clampX } from './geometry.js';

export interface CanvasInteractionOptions {
    canvas: HTMLCanvasElement;
    getGeometry: (cssWidth: number, cssHeight: number) => CanvasGeometry;
    getMappingViewport: () => TimeRange;
    getViewport: () => TimeRange;
    getRange: () => TimeRange | null;
    getDomain: () => TimeRange;
    liveRange: (range: TimeRange | null, viewport?: TimeRange) => void;
    commitRange: (range: TimeRange | null, source: RangeChangeSource) => void;
    zoomToRange: (range: TimeRange) => void;
    followRangeViewport: boolean;
    onWheelViewport: (viewport: TimeRange) => void;
    enableWheelZoom: boolean;
}

interface ActiveDrag {
    pointerId: number;
    drag: RangeDragState;
    previousRange: TimeRange | null;
    previousViewport: TimeRange;
}

function dragCursor(mode: RangeDragState['mode']): string {
    if (mode === 'slide') {
        return 'grabbing';
    }
    if (mode === 'resize-start' || mode === 'resize-end') {
        return 'ew-resize';
    }
    return 'crosshair';
}

export function attachCanvasInteractions(options: CanvasInteractionOptions): () => void {
    const { canvas } = options;
    let activeDrag: ActiveDrag | null = null;

    const relativeX = (event: { clientX: number }): number => {
        return event.clientX - canvas.getBoundingClientRect().left;
    };

    const currentGeometry = (): CanvasGeometry => {
        return options.getGeometry(canvas.clientWidth, canvas.clientHeight);
    };

    const updateHoverCursor = (x: number): void => {
        const hit = hitTestSelection(
            options.getRange(),
            x,
            options.getMappingViewport(),
            currentGeometry()
        );
        if (hit === 'slide') {
            canvas.style.cursor = 'grab';
            return;
        }
        if (hit === 'resize-start' || hit === 'resize-end') {
            canvas.style.cursor = 'ew-resize';
            return;
        }
        canvas.style.cursor = 'crosshair';
    };

    const onPointerDown = (event: PointerEvent): void => {
        if (event.button !== 0) {
            return;
        }

        const x = relativeX(event);
        const geometry = currentGeometry();
        const mappingViewport = options.getMappingViewport();
        const range = options.getRange();
        const hit = hitTestSelection(range, x, mappingViewport, geometry);
        const mode = hit ?? 'draw';
        const drag = beginRangeDrag(mode, x, range, mappingViewport, geometry);
        activeDrag = {
            pointerId: event.pointerId,
            drag,
            previousRange: range,
            previousViewport: options.getViewport()
        };
        try {
            canvas.setPointerCapture(event.pointerId);
        } catch (error) {
            void error;
        }
        event.preventDefault();
        canvas.style.cursor = dragCursor(mode);
    };

    const onPointerMove = (event: PointerEvent): void => {
        const x = relativeX(event);
        const geometry = currentGeometry();

        if (activeDrag !== null && activeDrag.pointerId === event.pointerId) {
            const next = updateRangeDrag(
                activeDrag.drag,
                x,
                options.getMappingViewport(),
                geometry,
                options.getDomain()
            );
            if (next !== null) {
                const nextViewport = resolveDragViewport(
                    options.getViewport(),
                    next,
                    options.getDomain(),
                    options.followRangeViewport
                );
                if (nextViewport === null) {
                    options.liveRange(next);
                } else {
                    options.liveRange(next, nextViewport);
                }
            }
            canvas.style.cursor = dragCursor(activeDrag.drag.mode);
            event.preventDefault();
            return;
        }

        updateHoverCursor(x);
    };

    const onPointerUp = (event: PointerEvent): void => {
        if (activeDrag === null || activeDrag.pointerId !== event.pointerId) {
            return;
        }

        const x = relativeX(event);
        const geometry = currentGeometry();
        const finalRange = updateRangeDrag(
            activeDrag.drag,
            x,
            options.getMappingViewport(),
            geometry,
            options.getDomain()
        );
        try {
            canvas.releasePointerCapture(event.pointerId);
        } catch (error) {
            void error;
        }
        const drag = activeDrag.drag;
        const previousViewport = activeDrag.previousViewport;
        activeDrag = null;

        if (drag.mode === 'draw') {
            const commit = resolveDrawCommit(drag, x, finalRange, options.followRangeViewport);
            if (commit.range === null) {
                options.commitRange(null, 'clear');
                if (
                    options.followRangeViewport &&
                    !rangesEqual(options.getViewport(), previousViewport)
                ) {
                    options.liveRange(null, previousViewport);
                }
            } else {
                options.commitRange(commit.range, 'draw');
                if (commit.zoomViewport) {
                    options.zoomToRange(commit.range);
                }
            }
        } else if (finalRange !== null && !rangesEqual(finalRange, drag.baseRange)) {
            options.commitRange(finalRange, drag.mode === 'slide' ? 'slide' : 'resize');
            if (options.followRangeViewport) {
                options.zoomToRange(finalRange);
            }
        }

        event.preventDefault();
        updateHoverCursor(x);
    };

    const onPointerCancel = (event: PointerEvent): void => {
        if (activeDrag === null || activeDrag.pointerId !== event.pointerId) {
            return;
        }

        const previousRange = activeDrag.previousRange;
        const previousViewport = activeDrag.previousViewport;
        activeDrag = null;
        try {
            canvas.releasePointerCapture(event.pointerId);
        } catch (error) {
            void error;
        }
        if (options.followRangeViewport) {
            options.liveRange(previousRange, previousViewport);
        } else {
            options.liveRange(previousRange);
        }
        updateHoverCursor(relativeX(event));
        event.preventDefault();
    };

    const onDoubleClick = (event: MouseEvent): void => {
        const x = relativeX(event);
        const geometry = currentGeometry();
        const range = options.getRange();
        if (
            range !== null &&
            hitTestSelection(range, x, options.getMappingViewport(), geometry) !== null
        ) {
            event.preventDefault();
            options.zoomToRange(range);
        }
    };

    const onWheel = (event: WheelEvent): void => {
        event.preventDefault();
        const geometry = currentGeometry();
        const viewport = options.getViewport();
        const domain = options.getDomain();
        const x = clampX(relativeX(event), geometry);
        let next: TimeRange;

        if (event.shiftKey) {
            const rawDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY)
                ? event.deltaX
                : event.deltaY;
            const deltaSeconds = rawDelta * rangeSpan(viewport) * 0.0015;
            next = panViewport(viewport, deltaSeconds, domain);
        } else {
            const anchorTime = mapXToTime(x, viewport, geometry.trackX0, geometry.trackX1);
            const factor = Math.exp(event.deltaY * 0.0015);
            next = zoomViewport(viewport, factor, anchorTime, domain);
        }

        if (!rangesEqual(viewport, next)) {
            options.onWheelViewport(next);
        }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('dblclick', onDoubleClick);
    if (options.enableWheelZoom) {
        canvas.addEventListener('wheel', onWheel, { passive: false });
    }

    return () => {
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerCancel);
        canvas.removeEventListener('dblclick', onDoubleClick);
        if (options.enableWheelZoom) {
            canvas.removeEventListener('wheel', onWheel);
        }
    };
}
