import * as assert from 'assert';
import type { TimeRange } from '../../shared/timelineTypes.js';
import type { InteractionGeometry, RangeDragState } from '../../shared/rangeInteraction.js';
import {
    DEFAULT_DRAW_THRESHOLD_PX,
    DEFAULT_HANDLE_PX,
    beginRangeDrag,
    hitTestSelection,
    isClickGesture,
    resolveDragViewport,
    resolveDrawCommit,
    updateRangeDrag
} from '../../shared/rangeInteraction.js';

function assertApprox(actual: number, expected: number, tolerance = 1e-12): void {
    const scale = Math.max(1, Math.abs(actual), Math.abs(expected));
    assert.ok(
        Math.abs(actual - expected) <= scale * tolerance,
        `expected ${actual} to be within ${tolerance} of ${expected}`
    );
}

function assertRangeClose(actual: TimeRange | null, expected: TimeRange, tolerance = 1e-12): void {
    if (actual === null) {
        assert.fail('expected a range but received null');
    }
    assertApprox(actual.start, expected.start, tolerance);
    assertApprox(actual.end, expected.end, tolerance);
}

const geometry: InteractionGeometry = { trackX0: 0, trackX1: 1000 };
const viewport: TimeRange = { start: 0, end: 100 };
const domain: TimeRange = { start: 0, end: 100 };

suite('rangeInteraction hitTestSelection', () => {
    test('returns null for a null range', () => {
        assert.strictEqual(hitTestSelection(null, 400, viewport, geometry), null);
    });

    test('returns slide when x is strictly inside the range beyond handles', () => {
        const range = { start: 20, end: 60 };
        assert.strictEqual(hitTestSelection(range, 400, viewport, geometry), 'slide');
        assert.strictEqual(hitTestSelection(range, 207, viewport, geometry), 'slide');
        assert.strictEqual(hitTestSelection(range, 593, viewport, geometry), 'slide');
    });

    test('returns resize handles on edges and within handle distance', () => {
        const range = { start: 20, end: 60 };
        assert.strictEqual(hitTestSelection(range, 200, viewport, geometry), 'resize-start');
        assert.strictEqual(hitTestSelection(range, 195, viewport, geometry), 'resize-start');
        assert.strictEqual(hitTestSelection(range, 194, viewport, geometry), 'resize-start');
        assert.strictEqual(hitTestSelection(range, 600, viewport, geometry), 'resize-end');
        assert.strictEqual(hitTestSelection(range, 605, viewport, geometry), 'resize-end');
        assert.strictEqual(hitTestSelection(range, 606, viewport, geometry), 'resize-end');
    });

    test('returns null outside the range and handle zones', () => {
        const range = { start: 20, end: 60 };
        assert.strictEqual(hitTestSelection(range, 193, viewport, geometry), null);
        assert.strictEqual(hitTestSelection(range, 607, viewport, geometry), null);
        assert.strictEqual(hitTestSelection(range, 50, viewport, geometry), null);
        assert.strictEqual(hitTestSelection(range, 700, viewport, geometry), null);
    });

    test('uses the default handle size and honors custom handle sizes', () => {
        const range = { start: 20, end: 60 };
        assert.strictEqual(DEFAULT_HANDLE_PX, 6);
        assert.strictEqual(hitTestSelection(range, 206, viewport, geometry, 6), 'resize-start');
        assert.strictEqual(hitTestSelection(range, 207, viewport, geometry, 6), 'slide');
        assert.strictEqual(hitTestSelection(range, 190, viewport, geometry, 10), 'resize-start');
        assert.strictEqual(hitTestSelection(range, 189, viewport, geometry, 10), null);
        assert.strictEqual(hitTestSelection(range, 200, viewport, geometry, 0), 'resize-start');
        assert.strictEqual(hitTestSelection(range, 201, viewport, geometry, 0), 'slide');
        assert.strictEqual(hitTestSelection(range, 600, viewport, geometry, 0), 'resize-end');
        assert.strictEqual(hitTestSelection(range, 599, viewport, geometry, 0), 'slide');
    });

    test('prefers resize-start on equal handle distances', () => {
        const point = { start: 50, end: 50 };
        assert.strictEqual(hitTestSelection(point, 500, viewport, geometry), 'resize-start');
        assert.strictEqual(hitTestSelection(point, 503, viewport, geometry), 'resize-start');
        assert.strictEqual(hitTestSelection(point, 506, viewport, geometry), 'resize-start');
        assert.strictEqual(hitTestSelection(point, 507, viewport, geometry), null);
    });

    test('picks the nearest handle when handles overlap', () => {
        const narrow = { start: 50, end: 50.5 };
        assert.strictEqual(hitTestSelection(narrow, 500, viewport, geometry), 'resize-start');
        assert.strictEqual(hitTestSelection(narrow, 502.5, viewport, geometry), 'resize-start');
        assert.strictEqual(hitTestSelection(narrow, 503, viewport, geometry), 'resize-end');
        assert.strictEqual(hitTestSelection(narrow, 504, viewport, geometry), 'resize-end');
    });

    test('handles reversed ranges with handles on mapped sides', () => {
        const reversed = { start: 60, end: 20 };
        assert.strictEqual(hitTestSelection(reversed, 600, viewport, geometry), 'resize-start');
        assert.strictEqual(hitTestSelection(reversed, 200, viewport, geometry), 'resize-end');
        assert.strictEqual(hitTestSelection(reversed, 400, viewport, geometry), 'slide');
        assert.strictEqual(hitTestSelection(reversed, 100, viewport, geometry), null);
    });

    test('maps hit testing through a zoomed viewport and offset track', () => {
        const mappedViewport = { start: 0, end: 10 };
        const mappedGeometry = { trackX0: 100, trackX1: 500 };
        const range = { start: 2, end: 6 };
        assert.strictEqual(hitTestSelection(range, 180, mappedViewport, mappedGeometry), 'resize-start');
        assert.strictEqual(hitTestSelection(range, 174, mappedViewport, mappedGeometry), 'resize-start');
        assert.strictEqual(hitTestSelection(range, 173, mappedViewport, mappedGeometry), null);
        assert.strictEqual(hitTestSelection(range, 340, mappedViewport, mappedGeometry), 'resize-end');
        assert.strictEqual(hitTestSelection(range, 346, mappedViewport, mappedGeometry), 'resize-end');
        assert.strictEqual(hitTestSelection(range, 347, mappedViewport, mappedGeometry), null);
        assert.strictEqual(hitTestSelection(range, 260, mappedViewport, mappedGeometry), 'slide');
    });
});

suite('rangeInteraction beginRangeDrag and click detection', () => {
    test('clamps x to the track and maps the clamped x to time', () => {
        const range = { start: 20, end: 60 };
        const dragGeometry = { trackX0: 100, trackX1: 500 };
        const left = beginRangeDrag('slide', 50, range, viewport, dragGeometry);
        assert.strictEqual(left.mode, 'slide');
        assert.strictEqual(left.startX, 100);
        assert.strictEqual(left.startTime, 0);
        assert.strictEqual(left.baseRange, range);
        const right = beginRangeDrag('slide', 600, range, viewport, dragGeometry);
        assert.strictEqual(right.startX, 500);
        assert.strictEqual(right.startTime, 100);
        const middle = beginRangeDrag('slide', 250, range, viewport, dragGeometry);
        assert.strictEqual(middle.startX, 250);
        assertApprox(middle.startTime, 37.5);
    });

    test('clamps start time to the viewport for zoomed viewports', () => {
        const zoomViewport = { start: 20, end: 60 };
        const range = { start: 30, end: 40 };
        const middle = beginRangeDrag('slide', 500, range, zoomViewport, geometry);
        assert.strictEqual(middle.startX, 500);
        assertApprox(middle.startTime, 40);
        const atEnd = beginRangeDrag('slide', 5000, range, zoomViewport, geometry);
        assert.strictEqual(atEnd.startX, 1000);
        assert.strictEqual(atEnd.startTime, 60);
    });

    test('stores a null base range for draw and preserves it for other modes', () => {
        const range = { start: 20, end: 60 };
        const draw = beginRangeDrag('draw', 500, range, viewport, geometry);
        assert.strictEqual(draw.mode, 'draw');
        assert.strictEqual(draw.baseRange, null);
        assert.strictEqual(draw.startX, 500);
        assert.strictEqual(draw.startTime, 50);
        for (const mode of ['slide', 'resize-start', 'resize-end'] as const) {
            const drag = beginRangeDrag(mode, 500, range, viewport, geometry);
            assert.strictEqual(drag.mode, mode);
            assert.strictEqual(drag.baseRange, range);
        }
        const slideWithoutRange = beginRangeDrag('slide', 500, null, viewport, geometry);
        assert.strictEqual(slideWithoutRange.baseRange, null);
    });

    test('identifies draw clicks below the threshold only', () => {
        assert.strictEqual(DEFAULT_DRAW_THRESHOLD_PX, 4);
        const drag: RangeDragState = { mode: 'draw', startX: 100, startTime: 50, baseRange: null };
        assert.strictEqual(isClickGesture(drag, 100), true);
        assert.strictEqual(isClickGesture(drag, 103), true);
        assert.strictEqual(isClickGesture(drag, 97), true);
        assert.strictEqual(isClickGesture(drag, 104), false);
        assert.strictEqual(isClickGesture(drag, 96), false);
        assert.strictEqual(isClickGesture(drag, 110), false);
    });

    test('honors custom click thresholds', () => {
        const drag: RangeDragState = { mode: 'draw', startX: 100, startTime: 50, baseRange: null };
        assert.strictEqual(isClickGesture(drag, 109, 10), true);
        assert.strictEqual(isClickGesture(drag, 110, 10), false);
        assert.strictEqual(isClickGesture(drag, 100, 0), false);
        assert.strictEqual(isClickGesture(drag, 100, -1), false);
    });

    test('never treats non-draw drags as clicks', () => {
        for (const mode of ['slide', 'resize-start', 'resize-end'] as const) {
            const drag: RangeDragState = {
                mode,
                startX: 100,
                startTime: 50,
                baseRange: { start: 20, end: 60 }
            };
            assert.strictEqual(isClickGesture(drag, 100), false);
            assert.strictEqual(isClickGesture(drag, 101), false);
        }
    });
});

suite('rangeInteraction resolveDragViewport', () => {
    const domain = { start: 0, end: 100 };

    test('returns null when viewport following is disabled', () => {
        assert.strictEqual(
            resolveDragViewport({ start: 0, end: 100 }, { start: 20, end: 40 }, domain, false),
            null
        );
    });

    test('zooms the viewport to the dragged range while following', () => {
        assert.deepStrictEqual(
            resolveDragViewport({ start: 0, end: 100 }, { start: 20, end: 40 }, domain, true),
            { start: 20, end: 40 }
        );
        assert.deepStrictEqual(
            resolveDragViewport({ start: 20, end: 40 }, { start: 60, end: 80 }, domain, true),
            { start: 60, end: 80 }
        );
    });

    test('clamps and expands the followed range like zoom-to-selection', () => {
        assert.deepStrictEqual(
            resolveDragViewport({ start: 0, end: 100 }, { start: -10, end: 25 }, domain, true),
            { start: 0, end: 25 }
        );
        const tiny = resolveDragViewport(
            { start: 0, end: 100 },
            { start: 50, end: 50.00000001 },
            domain,
            true
        );
        assert.ok(tiny !== null);
        assertRangeClose(tiny, { start: 49.999950005, end: 50.000050005 }, 1e-9);
    });
});

suite('rangeInteraction resolveDrawCommit', () => {
    const drawDrag: RangeDragState = { mode: 'draw', startX: 100, startTime: 10, baseRange: null };

    test('clears a click gesture without zooming even when zoom on draw is enabled', () => {
        const finalRange = { start: 10, end: 30 };
        assert.deepStrictEqual(
            resolveDrawCommit(drawDrag, 102, finalRange, true),
            { range: null, zoomViewport: false }
        );
        assert.deepStrictEqual(
            resolveDrawCommit(drawDrag, 100, null, false),
            { range: null, zoomViewport: false }
        );
    });

    test('clears a drag with no range without zooming', () => {
        assert.deepStrictEqual(
            resolveDrawCommit(drawDrag, 300, null, true),
            { range: null, zoomViewport: false }
        );
        assert.deepStrictEqual(
            resolveDrawCommit(drawDrag, 300, null, false),
            { range: null, zoomViewport: false }
        );
    });

    test('commits the drawn range and zooms only when zoom on draw is enabled', () => {
        const finalRange = { start: 10, end: 30 };
        assert.deepStrictEqual(
            resolveDrawCommit(drawDrag, 300, finalRange, true),
            { range: finalRange, zoomViewport: true }
        );
        assert.deepStrictEqual(
            resolveDrawCommit(drawDrag, 300, finalRange, false),
            { range: finalRange, zoomViewport: false }
        );
    });
});

suite('rangeInteraction updateRangeDrag drawing', () => {
    const drawDrag: RangeDragState = { mode: 'draw', startX: 500, startTime: 50, baseRange: null };

    test('returns null for click gestures below the threshold', () => {
        assert.strictEqual(updateRangeDrag(drawDrag, 500, viewport, geometry, domain), null);
        assert.strictEqual(updateRangeDrag(drawDrag, 502, viewport, geometry, domain), null);
        assert.strictEqual(updateRangeDrag(drawDrag, 503, viewport, geometry, domain), null);
    });

    test('draws forward and backward with normalized endpoints', () => {
        assertRangeClose(updateRangeDrag(drawDrag, 700, viewport, geometry, domain), { start: 50, end: 70 });
        assertRangeClose(updateRangeDrag(drawDrag, 300, viewport, geometry, domain), { start: 30, end: 50 });
        assertRangeClose(updateRangeDrag(drawDrag, 504, viewport, geometry, domain), { start: 50, end: 50.4 });
    });

    test('clamps the drawn pointer to the track and domain', () => {
        assertRangeClose(updateRangeDrag(drawDrag, -100, viewport, geometry, domain), { start: 0, end: 50 });
        assertRangeClose(updateRangeDrag(drawDrag, 1500, viewport, geometry, domain), { start: 50, end: 100 });
        const wideViewport = { start: -10, end: 110 };
        const wideDrag: RangeDragState = { mode: 'draw', startX: 500, startTime: 50, baseRange: null };
        assertRangeClose(updateRangeDrag(wideDrag, -100, wideViewport, geometry, domain), { start: 0, end: 50 });
        assertRangeClose(updateRangeDrag(wideDrag, 1500, wideViewport, geometry, domain), { start: 50, end: 100 });
    });

    test('rejects draws below the minimum domain span', () => {
        assert.strictEqual(updateRangeDrag(drawDrag, 500, viewport, geometry, domain, 0), null);
        assert.strictEqual(updateRangeDrag(drawDrag, 500.0005, viewport, geometry, domain, 0), null);
        const accepted = updateRangeDrag(drawDrag, 500.0012, viewport, geometry, domain, 0);
        if (accepted === null) {
            assert.fail('expected draw range above minimum span');
        }
        assertRangeClose(accepted, { start: 50, end: 50.00012 });
    });
});

suite('rangeInteraction updateRangeDrag slide and resize', () => {
    test('slides by time delta preserving width and clamps to domain', () => {
        const base = { start: 20, end: 40 };
        const drag = beginRangeDrag('slide', 300, base, viewport, geometry);
        assertRangeClose(updateRangeDrag(drag, 400, viewport, geometry, domain), { start: 30, end: 50 });
        assertRangeClose(updateRangeDrag(drag, 250, viewport, geometry, domain), { start: 15, end: 35 });
        assertRangeClose(updateRangeDrag(drag, 200, viewport, geometry, domain), { start: 10, end: 30 });
        assertRangeClose(updateRangeDrag(drag, 1000, viewport, geometry, domain), { start: 80, end: 100 });
        assertRangeClose(updateRangeDrag(drag, 0, viewport, geometry, domain), { start: 0, end: 20 });
        assertRangeClose(updateRangeDrag(drag, 2000, viewport, geometry, domain), { start: 80, end: 100 });
    });

    test('slides using the mapped zoomed viewport', () => {
        const zoomViewport = { start: 20, end: 60 };
        const base = { start: 30, end: 40 };
        const drag = beginRangeDrag('slide', 500, base, zoomViewport, geometry);
        assertApprox(drag.startTime, 40);
        assertRangeClose(updateRangeDrag(drag, 750, zoomViewport, geometry, domain), { start: 40, end: 50 });
        assertRangeClose(updateRangeDrag(drag, 250, zoomViewport, geometry, domain), { start: 20, end: 30 });
    });

    test('resizes the start edge with domain and min-span clamps', () => {
        const base = { start: 20, end: 60 };
        const drag = beginRangeDrag('resize-start', 200, base, viewport, geometry);
        assertRangeClose(updateRangeDrag(drag, 100, viewport, geometry, domain), { start: 10, end: 60 });
        assertRangeClose(updateRangeDrag(drag, 500, viewport, geometry, domain), { start: 50, end: 60 });
        assertRangeClose(updateRangeDrag(drag, 0, viewport, geometry, domain), { start: 0, end: 60 });
        assertRangeClose(updateRangeDrag(drag, 2000, viewport, geometry, domain), { start: 59.9999, end: 60 });
    });

    test('resizes the end edge with domain and min-span clamps', () => {
        const base = { start: 20, end: 60 };
        const drag = beginRangeDrag('resize-end', 600, base, viewport, geometry);
        assertRangeClose(updateRangeDrag(drag, 800, viewport, geometry, domain), { start: 20, end: 80 });
        assertRangeClose(updateRangeDrag(drag, 400, viewport, geometry, domain), { start: 20, end: 40 });
        assertRangeClose(updateRangeDrag(drag, 2000, viewport, geometry, domain), { start: 20, end: 100 });
        assertRangeClose(updateRangeDrag(drag, -200, viewport, geometry, domain), { start: 20, end: 20.0001 });
    });

    test('resizes using the mapped zoomed viewport', () => {
        const zoomViewport = { start: 20, end: 60 };
        const base = { start: 30, end: 40 };
        const startDrag = beginRangeDrag('resize-start', 250, base, zoomViewport, geometry);
        assertRangeClose(updateRangeDrag(startDrag, 125, zoomViewport, geometry, domain), { start: 25, end: 40 });
        const endDrag = beginRangeDrag('resize-end', 500, base, zoomViewport, geometry);
        assertRangeClose(updateRangeDrag(endDrag, 750, zoomViewport, geometry, domain), { start: 30, end: 50 });
    });

    test('resizes relative to the pointer grab point and stays unchanged without movement', () => {
        const base = { start: 20, end: 60 };
        const endDrag = beginRangeDrag('resize-end', 590, base, viewport, geometry);
        assertApprox(endDrag.startTime, 59);
        assertRangeClose(updateRangeDrag(endDrag, 590, viewport, geometry, domain), { start: 20, end: 60 });
        assertRangeClose(updateRangeDrag(endDrag, 690, viewport, geometry, domain), { start: 20, end: 70 });

        const startDrag = beginRangeDrag('resize-start', 210, base, viewport, geometry);
        assertApprox(startDrag.startTime, 21);
        assertRangeClose(updateRangeDrag(startDrag, 210, viewport, geometry, domain), { start: 20, end: 60 });
        assertRangeClose(updateRangeDrag(startDrag, 110, viewport, geometry, domain), { start: 10, end: 60 });
    });

    test('returns null for non-draw drags without a base range', () => {
        for (const mode of ['slide', 'resize-start', 'resize-end'] as const) {
            const drag = beginRangeDrag(mode, 500, null, viewport, geometry);
            assert.strictEqual(drag.baseRange, null);
            assert.strictEqual(updateRangeDrag(drag, 700, viewport, geometry, domain), null);
        }
    });
});
