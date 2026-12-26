import * as assert from 'assert';
import type { TimeRange, TimelineData, TimelineItem } from '../../shared/timelineTypes.js';
import {
    MIN_SPAN_FRACTION,
    clampRangeToDomain,
    clampTime,
    clampViewport,
    fitDomain,
    getDataDomain,
    isViewportZoomed,
    itemOverlapsRange,
    itemsInRange,
    mapTimeToX,
    mapXToTime,
    minSelectionSpan,
    normalizeRange,
    panViewport,
    rangeSpan,
    rangesEqual,
    resizeRange,
    selectedItemIds,
    slideRange,
    zoomRangeForItem,
    zoomToItem,
    zoomToRange,
    zoomViewport
} from '../../shared/rangeMath.js';

function assertApprox(actual: number, expected: number, tolerance = 1e-12): void {
    const scale = Math.max(1, Math.abs(actual), Math.abs(expected));
    assert.ok(
        Math.abs(actual - expected) <= scale * tolerance,
        `expected ${actual} to be within ${tolerance} of ${expected}`
    );
}

function assertRangeClose(actual: TimeRange, expected: TimeRange, tolerance = 1e-12): void {
    assertApprox(actual.start, expected.start, tolerance);
    assertApprox(actual.end, expected.end, tolerance);
}

function makeItem(id: string, start: number, end: number): TimelineItem {
    return { id, label: id, lane: 'Lane', start, end };
}

function makeData(items: TimelineItem[], domain?: TimeRange): TimelineData {
    return {
        id: 'data',
        title: 'Data',
        sourceKind: 'sample',
        items,
        domain
    };
}

suite('rangeMath normalization and equality', () => {
    test('normalizes ordered, reversed, and equal endpoints', () => {
        assert.deepStrictEqual(normalizeRange(1, 5), { start: 1, end: 5 });
        assert.deepStrictEqual(normalizeRange(5, 1), { start: 1, end: 5 });
        assert.deepStrictEqual(normalizeRange(3, 3), { start: 3, end: 3 });
        assert.deepStrictEqual(normalizeRange(2, -3), { start: -3, end: 2 });
    });

    test('computes non-negative spans', () => {
        assert.strictEqual(rangeSpan({ start: 2, end: 7 }), 5);
        assert.strictEqual(rangeSpan({ start: -3, end: 1 }), 4);
        assert.strictEqual(rangeSpan({ start: 5, end: 5 }), 0);
        assert.strictEqual(rangeSpan({ start: 7, end: 2 }), 0);
    });

    test('compares null ranges', () => {
        assert.strictEqual(rangesEqual(null, null), true);
        const range = { start: 0, end: 1 };
        assert.strictEqual(rangesEqual(range, null), false);
        assert.strictEqual(rangesEqual(null, range), false);
    });

    test('compares equal ranges and differences within tolerance', () => {
        assert.strictEqual(rangesEqual({ start: 0, end: 1 }, { start: 0, end: 1 }), true);
        assert.strictEqual(
            rangesEqual({ start: 0, end: 1 }, { start: 5e-13, end: 1 - 5e-13 }),
            true
        );
        assert.strictEqual(
            rangesEqual({ start: 1000, end: 1010 }, { start: 1000 + 5e-10, end: 1010 }),
            true
        );
    });

    test('rejects different ranges beyond tolerance', () => {
        assert.strictEqual(rangesEqual({ start: 0, end: 1 }, { start: 1e-9, end: 1 }), false);
        assert.strictEqual(rangesEqual({ start: 0, end: 1 }, { start: 0, end: 1 + 2e-9 }), false);
        assert.strictEqual(rangesEqual({ start: 0, end: 10 }, { start: 0, end: 20 }), false);
        assert.strictEqual(rangesEqual({ start: 0, end: 10 }, { start: 10, end: 0 }), false);
        assert.strictEqual(rangesEqual({ start: 0, end: 1 }, { start: 2, end: 3 }), false);
    });
});

suite('rangeMath clamping, domains, and selection', () => {
    test('clamps a time value to the domain', () => {
        const domain = { start: -5, end: 5 };
        assert.strictEqual(clampTime(0, domain), 0);
        assert.strictEqual(clampTime(-5, domain), -5);
        assert.strictEqual(clampTime(5, domain), 5);
        assert.strictEqual(clampTime(-10, domain), -5);
        assert.strictEqual(clampTime(10, domain), 5);
    });

    test('clamps a range to overlapping portions of the domain', () => {
        const domain = { start: 0, end: 10 };
        const contained = { start: 2, end: 8 };
        const result = clampRangeToDomain(contained, domain);
        assert.deepStrictEqual(result, { start: 2, end: 8 });
        assert.notStrictEqual(result, contained);
        assert.deepStrictEqual(clampRangeToDomain({ start: -5, end: 3 }, domain), { start: 0, end: 3 });
        assert.deepStrictEqual(clampRangeToDomain({ start: 7, end: 15 }, domain), { start: 7, end: 10 });
        assert.deepStrictEqual(clampRangeToDomain({ start: -5, end: 15 }, domain), { start: 0, end: 10 });
        assert.deepStrictEqual(clampRangeToDomain({ start: 0, end: 10 }, domain), { start: 0, end: 10 });
    });

    test('normalizes reversed ranges while clamping', () => {
        const domain = { start: 0, end: 5 };
        assert.deepStrictEqual(clampRangeToDomain({ start: 8, end: 2 }, domain), { start: 2, end: 5 });
        assert.deepStrictEqual(clampRangeToDomain({ start: 8, end: 3 }, { start: 0, end: 10 }), { start: 3, end: 8 });
    });

    test('returns null when a range does not positively overlap the domain', () => {
        const domain = { start: 0, end: 10 };
        assert.strictEqual(clampRangeToDomain({ start: -10, end: -1 }, domain), null);
        assert.strictEqual(clampRangeToDomain({ start: 11, end: 20 }, domain), null);
        assert.strictEqual(clampRangeToDomain({ start: 10, end: 20 }, domain), null);
        assert.strictEqual(clampRangeToDomain({ start: 0, end: 0 }, domain), null);
        assert.strictEqual(clampRangeToDomain({ start: 5, end: 5 }, domain), null);
        assert.strictEqual(clampRangeToDomain({ start: 15, end: 12 }, domain), null);
    });

    test('computes the minimum selection span with a degenerate fallback', () => {
        assert.strictEqual(MIN_SPAN_FRACTION, 1e-6);
        assert.strictEqual(minSelectionSpan({ start: 0, end: 100 }), 100 * MIN_SPAN_FRACTION);
        assert.strictEqual(minSelectionSpan({ start: 0, end: 1 }), MIN_SPAN_FRACTION);
        assert.strictEqual(minSelectionSpan({ start: 5, end: 5 }), Number.EPSILON);
        assert.strictEqual(minSelectionSpan({ start: 10, end: 0 }), Number.EPSILON);
    });

    test('uses explicit valid domains when present', () => {
        const items = [makeItem('a', 1, 4)];
        assert.deepStrictEqual(getDataDomain(makeData(items, { start: -2, end: 3 })), { start: -2, end: 3 });
        assert.deepStrictEqual(getDataDomain(makeData([], { start: 5, end: 10 })), { start: 5, end: 10 });
    });

    test('falls back to items when the explicit domain is invalid', () => {
        const items = [makeItem('a', 1, 4), makeItem('b', 2, 8)];
        const domains: Array<TimeRange | undefined> = [
            undefined,
            { start: 5, end: 5 },
            { start: 8, end: 2 },
            { start: NaN, end: 10 },
            { start: 0, end: NaN },
            { start: 0, end: Infinity },
            { start: -Infinity, end: 10 }
        ];
        for (const domain of domains) {
            assert.deepStrictEqual(getDataDomain(makeData(items, domain)), { start: 1, end: 8 });
        }
    });

    test('uses a unit fallback domain for empty or invalid items', () => {
        assert.deepStrictEqual(getDataDomain(makeData([])), { start: 0, end: 1 });
        assert.deepStrictEqual(getDataDomain(makeData([], { start: 1, end: 1 })), { start: 0, end: 1 });
    });

    test('pads a single point domain proportionally to its magnitude', () => {
        assert.deepStrictEqual(getDataDomain(makeData([makeItem('p', 0, 0)])), { start: -1e-9, end: 1e-9 });
        assert.deepStrictEqual(getDataDomain(makeData([makeItem('p', 100, 100)])), { start: 90, end: 110 });
        assert.deepStrictEqual(getDataDomain(makeData([makeItem('p', -100, -100)])), { start: -110, end: -90 });
    });

    test('spans multiple items including reversed item endpoints', () => {
        const data = makeData([
            makeItem('a', 3, 5),
            makeItem('b', 10, 8),
            makeItem('c', -2, 1)
        ]);
        assert.deepStrictEqual(getDataDomain(data), { start: -2, end: 10 });
    });

    test('falls back when item bounds contain non-finite values', () => {
        const cases = [
            [makeItem('nan', NaN, 5)],
            [makeItem('inf', 0, Infinity)],
            [makeItem('negInf', -Infinity, 1)],
            [makeItem('ok', 0, 2), makeItem('nan', NaN, 5)],
            [makeItem('ok', 0, 2), makeItem('inf', 1, Infinity)]
        ];
        for (const items of cases) {
            assert.deepStrictEqual(getDataDomain(makeData(items)), { start: 0, end: 1 });
        }
    });

    test('detects inclusive item overlap', () => {
        const item = makeItem('range', 2, 5);
        assert.strictEqual(itemOverlapsRange(item, { start: 5, end: 8 }), true);
        assert.strictEqual(itemOverlapsRange(item, { start: 0, end: 2 }), true);
        assert.strictEqual(itemOverlapsRange(item, { start: 3, end: 4 }), true);
        assert.strictEqual(itemOverlapsRange(makeItem('big', 0, 10), { start: 4, end: 6 }), true);
        assert.strictEqual(itemOverlapsRange(item, { start: 5.0001, end: 8 }), false);
        assert.strictEqual(itemOverlapsRange(item, { start: 0, end: 1.999 }), false);
        assert.strictEqual(itemOverlapsRange(item, { start: 6, end: 7 }), false);
    });

    test('detects zero-length point items inclusively', () => {
        const point = makeItem('point', 3, 3);
        assert.strictEqual(itemOverlapsRange(point, { start: 3, end: 4 }), true);
        assert.strictEqual(itemOverlapsRange(point, { start: 0, end: 3 }), true);
        assert.strictEqual(itemOverlapsRange(point, { start: 3, end: 3 }), true);
        assert.strictEqual(itemOverlapsRange(point, { start: 3.1, end: 4 }), false);
        assert.strictEqual(itemOverlapsRange(point, { start: 0, end: 2.9 }), false);
    });

    test('normalizes reversed items when testing overlap', () => {
        const reversed = makeItem('reversed', 8, 2);
        assert.strictEqual(itemOverlapsRange(reversed, { start: 2, end: 3 }), true);
        assert.strictEqual(itemOverlapsRange(reversed, { start: 7, end: 8 }), true);
        assert.strictEqual(itemOverlapsRange(reversed, { start: 8.5, end: 10 }), false);
        assert.strictEqual(itemOverlapsRange(reversed, { start: 0, end: 1.9 }), false);
    });

    test('filters inclusively and sorts by start, end, then id without mutating input', () => {
        const d = makeItem('d', 1, 10);
        const c = makeItem('c', 2, 4);
        const a = makeItem('a', 2, 8);
        const b = makeItem('b', 2, 8);
        const e = makeItem('e', 6, 3);
        const outside = makeItem('z', 20, 30);
        const input = [b, e, outside, d, a, c];
        const original = input.slice();
        const result = itemsInRange(input, { start: 0, end: 10 });
        assert.deepStrictEqual(result.map((entry) => entry.id), ['d', 'c', 'a', 'b', 'e']);
        assert.deepStrictEqual(input, original);
        assert.notStrictEqual(result, input);
        assert.strictEqual(result[0], d);
    });

    test('includes touching boundaries and point items in itemsInRange', () => {
        const items = [
            makeItem('touch-left', 1, 3),
            makeItem('touch-right', 5, 7),
            makeItem('point', 3, 3),
            makeItem('outside', 7.1, 9)
        ];
        const result = itemsInRange(items, { start: 3, end: 5 });
        assert.deepStrictEqual(result.map((entry) => entry.id), ['touch-left', 'point', 'touch-right']);
        assert.deepStrictEqual(itemsInRange(items, { start: 100, end: 200 }), []);
    });

    test('returns selected ids for a range in sorted order', () => {
        const items = [makeItem('b', 1, 4), makeItem('a', 0, 2), makeItem('c', 10, 12)];
        const original = items.slice();
        assert.deepStrictEqual(selectedItemIds(items, { start: 1, end: 2 }), ['a', 'b']);
        assert.deepStrictEqual(items, original);
        assert.deepStrictEqual(selectedItemIds(items, { start: 20, end: 30 }), []);
    });

    test('returns no selected ids for a null range', () => {
        const items = [makeItem('a', 0, 2)];
        assert.deepStrictEqual(selectedItemIds(items, null), []);
    });
});

suite('rangeMath viewport transformations', () => {
    test('keeps valid viewports within the domain', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(clampViewport({ start: 20, end: 40 }, domain), { start: 20, end: 40 });
        assert.deepStrictEqual(clampViewport({ start: -10, end: 20 }, domain), { start: 0, end: 30 });
        assert.deepStrictEqual(clampViewport({ start: 90, end: 120 }, domain), { start: 70, end: 100 });
        assert.deepStrictEqual(clampViewport({ start: -50, end: 150 }, domain), { start: 0, end: 100 });
        assert.deepStrictEqual(clampViewport({ start: 0, end: 100 }, domain), { start: 0, end: 100 });
    });

    test('returns the exact domain when the viewport spans the full domain or more', () => {
        const domain = { start: 10, end: 20 };
        assert.deepStrictEqual(clampViewport({ start: -5, end: 25 }, domain), { start: 10, end: 20 });
        assert.deepStrictEqual(clampViewport({ start: 12, end: 35 }, domain), { start: 10, end: 20 });
        assert.deepStrictEqual(clampViewport({ start: 10, end: 20 }, domain), { start: 10, end: 20 });
        assert.deepStrictEqual(clampViewport({ start: 12, end: 18 }, domain), { start: 12, end: 18 });
    });

    test('handles viewports starting at the domain boundary', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(clampViewport({ start: 0, end: 25 }, domain), { start: 0, end: 25 });
        assertRangeClose(clampViewport({ start: 0, end: 0.000001 }, domain), { start: 0, end: 0.0001 });
        assert.deepStrictEqual(clampViewport({ start: 75, end: 100 }, domain), { start: 75, end: 100 });
        assert.deepStrictEqual(clampViewport({ start: 75, end: 105 }, domain), { start: 70, end: 100 });
    });

    test('enforces minimum viewport span and domain bounds', () => {
        const domain = { start: 0, end: 100 };
        const expanded = clampViewport({ start: 50, end: 50.000001 }, domain);
        assertRangeClose(expanded, { start: 50, end: 50.0001 });
        assertApprox(rangeSpan(expanded), 1e-4);
        const nearRight = clampViewport({ start: 99.9999999, end: 100 }, domain);
        assertRangeClose(nearRight, { start: 99.9999, end: 100 });
    });

    test('falls back to the full domain for invalid viewports', () => {
        const domain = { start: 0, end: 100 };
        const invalid = [
            { start: NaN, end: 10 },
            { start: 0, end: NaN },
            { start: 0, end: Infinity },
            { start: 40, end: 20 },
            { start: 30, end: 30 }
        ];
        for (const viewport of invalid) {
            assert.deepStrictEqual(clampViewport(viewport, domain), { start: 0, end: 100 });
        }
    });

    test('returns a degenerate domain unchanged', () => {
        assert.deepStrictEqual(clampViewport({ start: 0, end: 10 }, { start: 5, end: 5 }), { start: 5, end: 5 });
    });

    test('fits normal, reversed, and zero-width domains', () => {
        assert.deepStrictEqual(fitDomain({ start: 10, end: 20 }), { start: 10, end: 20 });
        assert.deepStrictEqual(fitDomain({ start: 20, end: 10 }), { start: 10, end: 20 });
        assert.deepStrictEqual(fitDomain({ start: 5, end: 5 }), { start: 5, end: 6 });
        assert.deepStrictEqual(fitDomain({ start: -3, end: -3 }), { start: -3, end: -2 });
    });

    test('zooms to a range centered inside the domain and clamps to edges', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(zoomToRange({ start: 0, end: 100 }, { start: 20, end: 40 }, domain), { start: 20, end: 40 });
        assert.deepStrictEqual(zoomToRange({ start: 0, end: 100 }, { start: -10, end: 25 }, domain), { start: 0, end: 25 });
        assert.deepStrictEqual(zoomToRange({ start: 0, end: 100 }, { start: 80, end: 120 }, domain), { start: 80, end: 100 });
        assert.deepStrictEqual(zoomToRange({ start: 0, end: 100 }, { start: -50, end: 150 }, domain), { start: 0, end: 100 });
        assert.deepStrictEqual(zoomToRange({ start: 0, end: 100 }, { start: 0, end: 100 }, domain), { start: 0, end: 100 });
    });

    test('expands tiny ranges to the minimum selection span', () => {
        const domain = { start: 0, end: 100 };
        const centered = zoomToRange({ start: 0, end: 100 }, { start: 50, end: 50.00000001 }, domain);
        assertRangeClose(centered, { start: 49.999950005, end: 50.000050005 }, 1e-9);
        assertApprox(rangeSpan(centered), 1e-4);
        const left = zoomToRange({ start: 0, end: 100 }, { start: 0.00001, end: 0.00002 }, domain);
        assertRangeClose(left, { start: 0, end: 0.0001 });
        const right = zoomToRange({ start: 0, end: 100 }, { start: 99.99999, end: 99.999999 }, domain);
        assertRangeClose(right, { start: 99.9999, end: 100 });
    });

    test('detects whether a viewport is zoomed relative to the domain', () => {
        const domain = { start: 0, end: 100 };
        assert.strictEqual(isViewportZoomed({ start: 0, end: 100 }, domain), false);
        assert.strictEqual(isViewportZoomed({ start: -20, end: 120 }, domain), false);
        assert.strictEqual(isViewportZoomed({ start: 25, end: 75 }, domain), true);
        assert.strictEqual(isViewportZoomed({ start: 0, end: 50 }, domain), true);
        assert.strictEqual(isViewportZoomed({ start: 50, end: 100 }, domain), true);
    });

    test('builds zoom ranges for ranged and point items', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(zoomRangeForItem(makeItem('a', 20, 40), domain), { start: 20, end: 40 });
        assert.deepStrictEqual(zoomRangeForItem(makeItem('reversed', 40, 20), domain), { start: 20, end: 40 });
        assert.deepStrictEqual(zoomRangeForItem(makeItem('point', 50, 50), domain), { start: 47.5, end: 52.5 });
        assertRangeClose(
            zoomRangeForItem(makeItem('edge', 0, 0), domain),
            { start: -2.5, end: 2.5 }
        );
    });

    test('zooms the viewport to an item and clamps to the domain', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(
            zoomToItem({ start: 0, end: 100 }, makeItem('a', 20, 40), domain),
            { start: 20, end: 40 }
        );
        assert.deepStrictEqual(
            zoomToItem({ start: 0, end: 100 }, makeItem('point', 50, 50), domain),
            { start: 47.5, end: 52.5 }
        );
        assert.deepStrictEqual(
            zoomToItem({ start: 0, end: 100 }, makeItem('edge', 0, 0), domain),
            { start: 0, end: 2.5 }
        );
        assert.deepStrictEqual(
            zoomToItem({ start: 0, end: 100 }, makeItem('right-edge', 100, 100), domain),
            { start: 97.5, end: 100 }
        );
    });

    test('falls back to the clamped viewport when a range does not overlap', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(zoomToRange({ start: 10, end: 20 }, { start: 200, end: 300 }, domain), { start: 10, end: 20 });
        assert.deepStrictEqual(zoomToRange({ start: 10, end: 20 }, { start: -50, end: -10 }, domain), { start: 10, end: 20 });
        assert.deepStrictEqual(zoomToRange({ start: 10, end: 20 }, { start: 50, end: 50 }, domain), { start: 10, end: 20 });
        assert.deepStrictEqual(zoomToRange({ start: 90, end: 120 }, { start: 200, end: 300 }, domain), { start: 70, end: 100 });
    });

    test('pans within the domain and clamps at both edges', () => {
        const domain = { start: 0, end: 100 };
        const right = panViewport({ start: 20, end: 40 }, 10, domain);
        assert.deepStrictEqual(right, { start: 30, end: 50 });
        assert.strictEqual(rangeSpan(right), 20);
        assert.deepStrictEqual(panViewport({ start: 30, end: 50 }, -15, domain), { start: 15, end: 35 });
        assert.deepStrictEqual(panViewport({ start: 70, end: 90 }, 50, domain), { start: 80, end: 100 });
        assert.deepStrictEqual(panViewport({ start: 10, end: 30 }, -50, domain), { start: 0, end: 20 });
        assert.deepStrictEqual(panViewport({ start: 20, end: 40 }, 0, domain), { start: 20, end: 40 });
    });

    test('pans from a clamped viewport when input is invalid', () => {
        assert.deepStrictEqual(panViewport({ start: NaN, end: NaN }, 10, { start: 0, end: 100 }), { start: 0, end: 100 });
    });

    test('zooms in and out preserving the anchor fraction', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(zoomViewport({ start: 0, end: 100 }, 0.5, 50, domain), { start: 25, end: 75 });
        assert.deepStrictEqual(zoomViewport({ start: 25, end: 75 }, 2, 50, domain), { start: 0, end: 100 });
        assert.deepStrictEqual(zoomViewport({ start: 0, end: 100 }, 0.5, 25, domain), { start: 12.5, end: 62.5 });
        const anchored = zoomViewport({ start: 20, end: 60 }, 1.5, 30, domain);
        assert.deepStrictEqual(anchored, { start: 15, end: 75 });
        assertApprox((30 - anchored.start) / rangeSpan(anchored), 0.25);
        assert.deepStrictEqual(zoomViewport({ start: 20, end: 40 }, 1, 30, domain), { start: 20, end: 40 });
    });

    test('zooms to minimum and maximum spans and clamps edges', () => {
        const domain = { start: 0, end: 100 };
        const minZoom = zoomViewport({ start: 0, end: 100 }, 1e-12, 50, domain);
        assertRangeClose(minZoom, { start: 49.99995, end: 50.00005 });
        assertApprox(rangeSpan(minZoom), 1e-4);
        assert.deepStrictEqual(zoomViewport({ start: 40, end: 60 }, 10, 50, domain), { start: 0, end: 100 });
        assert.deepStrictEqual(zoomViewport({ start: 10, end: 30 }, 2, 30, domain), { start: 0, end: 40 });
        assert.deepStrictEqual(zoomViewport({ start: 70, end: 90 }, 2, 70, domain), { start: 60, end: 100 });
    });

    test('clamps anchors outside the viewport', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(zoomViewport({ start: 40, end: 60 }, 0.5, 0, domain), { start: 0, end: 10 });
    });

    test('returns the clamped viewport for invalid scale factors', () => {
        const domain = { start: 0, end: 100 };
        const invalidScales = [0, -1, NaN, Infinity, -Infinity];
        for (const scale of invalidScales) {
            assert.deepStrictEqual(zoomViewport({ start: 20, end: 40 }, scale, 30, domain), { start: 20, end: 40 });
            assert.deepStrictEqual(zoomViewport({ start: 90, end: 120 }, scale, 30, domain), { start: 70, end: 100 });
        }
    });

    test('slides a range within the domain preserving width', () => {
        const domain = { start: 0, end: 100 };
        const shifted = slideRange({ start: 20, end: 40 }, 10, domain);
        assert.deepStrictEqual(shifted, { start: 30, end: 50 });
        assert.strictEqual(rangeSpan(shifted), 20);
        assert.deepStrictEqual(slideRange({ start: 30, end: 50 }, -15, domain), { start: 15, end: 35 });
        assert.deepStrictEqual(slideRange({ start: 70, end: 90 }, 50, domain), { start: 80, end: 100 });
        assert.deepStrictEqual(slideRange({ start: 10, end: 30 }, -50, domain), { start: 0, end: 20 });
    });

    test('slideRange returns the full domain when width meets or exceeds domain span', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(slideRange({ start: 0, end: 100 }, 10, domain), { start: 0, end: 100 });
        assert.deepStrictEqual(slideRange({ start: 20, end: 120 }, 10, domain), { start: 0, end: 100 });
        assert.deepStrictEqual(slideRange({ start: -20, end: 120 }, 10, domain), { start: 0, end: 100 });
    });

    test('slideRange handles zero-width and out-of-domain ranges', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(slideRange({ start: 50, end: 50 }, 10, domain), { start: 60, end: 60 });
        assert.deepStrictEqual(slideRange({ start: 150, end: 160 }, 0, domain), { start: 90, end: 100 });
        assert.deepStrictEqual(slideRange({ start: -20, end: -10 }, 0, domain), { start: 0, end: 10 });
    });

    test('resizes the start edge with domain clamps and min span', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(resizeRange({ start: 20, end: 60 }, 'start', 10, domain), { start: 10, end: 60 });
        assert.deepStrictEqual(resizeRange({ start: 20, end: 60 }, 'start', -10, domain), { start: 0, end: 60 });
        assertRangeClose(resizeRange({ start: 20, end: 60 }, 'start', 100, domain), { start: 59.9999, end: 60 });
        assertRangeClose(resizeRange({ start: 20, end: 60 }, 'start', 59.99995, domain), { start: 59.9999, end: 60 });
    });

    test('resizes the end edge with domain clamps and min span', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(resizeRange({ start: 20, end: 60 }, 'end', 80, domain), { start: 20, end: 80 });
        assert.deepStrictEqual(resizeRange({ start: 20, end: 60 }, 'end', 150, domain), { start: 20, end: 100 });
        assertRangeClose(resizeRange({ start: 20, end: 60 }, 'end', -10, domain), { start: 20, end: 20.0001 });
        assertRangeClose(resizeRange({ start: 20, end: 60 }, 'end', 19, domain), { start: 20, end: 20.0001 });
    });

    test('normalizes reversed base ranges before resizing', () => {
        const domain = { start: 0, end: 100 };
        assert.deepStrictEqual(resizeRange({ start: 60, end: 20 }, 'start', 10, domain), { start: 10, end: 60 });
        assert.deepStrictEqual(resizeRange({ start: 60, end: 20 }, 'end', 80, domain), { start: 20, end: 80 });
    });

    test('resizes from a fallback range when the base has no domain overlap', () => {
        const domain = { start: 0, end: 100 };
        assertRangeClose(resizeRange({ start: 150, end: 160 }, 'end', 0, domain), { start: 0, end: 0.0001 });
        assertRangeClose(resizeRange({ start: 150, end: 160 }, 'start', 10, domain), { start: 0, end: 0.0001 });
        assert.deepStrictEqual(resizeRange({ start: -10, end: 120 }, 'start', 10, domain), { start: 10, end: 100 });
        assert.deepStrictEqual(resizeRange({ start: -10, end: 120 }, 'end', 90, domain), { start: 0, end: 90 });
    });

    test('expands tiny base ranges to the minimum span while resizing', () => {
        const domain = { start: 0, end: 100 };
        const base = { start: 50, end: 50.00000001 };
        assertRangeClose(resizeRange(base, 'start', 50, domain), { start: 49.99990001, end: 50.00000001 }, 1e-9);
        assertRangeClose(resizeRange(base, 'end', 50, domain), { start: 50, end: 50.0001 }, 1e-9);
    });
});

suite('rangeMath coordinate mapping', () => {
    test('maps times to x positions and extrapolates beyond the viewport', () => {
        const viewport = { start: 0, end: 10 };
        assertApprox(mapTimeToX(0, viewport, 100, 500), 100);
        assertApprox(mapTimeToX(10, viewport, 100, 500), 500);
        assertApprox(mapTimeToX(5, viewport, 100, 500), 300);
        assertApprox(mapTimeToX(2.5, viewport, 100, 500), 200);
        assertApprox(mapTimeToX(-5, viewport, 100, 500), -100);
        assertApprox(mapTimeToX(15, viewport, 100, 500), 700);
    });

    test('maps x positions back to times and extrapolates', () => {
        const viewport = { start: 0, end: 10 };
        assertApprox(mapXToTime(100, viewport, 100, 500), 0);
        assertApprox(mapXToTime(500, viewport, 100, 500), 10);
        assertApprox(mapXToTime(300, viewport, 100, 500), 5);
        assertApprox(mapXToTime(50, viewport, 100, 500), -1.25);
        assertApprox(mapXToTime(700, viewport, 100, 500), 15);
    });

    test('round-trips times and x positions including reversed tracks', () => {
        const viewport = { start: 0, end: 10 };
        for (const time of [0, 2.5, 5, 7.5, 10]) {
            assertApprox(mapXToTime(mapTimeToX(time, viewport, 100, 500), viewport, 100, 500), time);
            assertApprox(mapXToTime(mapTimeToX(time, viewport, 500, 100), viewport, 500, 100), time);
        }
        assertApprox(mapTimeToX(5, viewport, 500, 100), 300);
        assertApprox(mapXToTime(300, viewport, 500, 100), 5);
    });

    test('handles offset and negative viewports', () => {
        const viewport = { start: -10, end: 10 };
        assertApprox(mapTimeToX(-10, viewport, 0, 200), 0);
        assertApprox(mapTimeToX(0, viewport, 0, 200), 100);
        assertApprox(mapTimeToX(10, viewport, 0, 200), 200);
        assertApprox(mapXToTime(100, viewport, 0, 200), 0);
    });

    test('handles degenerate viewports', () => {
        const collapsed = { start: 5, end: 5 };
        assert.strictEqual(mapTimeToX(5, collapsed, 100, 500), 100);
        assert.strictEqual(mapTimeToX(0, collapsed, 100, 500), 100);
        assert.strictEqual(mapXToTime(300, collapsed, 100, 500), 5);
        assert.strictEqual(mapXToTime(100, collapsed, 100, 500), 5);
        const reversed = { start: 10, end: 0 };
        assert.strictEqual(mapTimeToX(5, reversed, 100, 500), 100);
        assert.strictEqual(mapXToTime(300, reversed, 100, 500), 10);
    });

    test('handles degenerate tracks', () => {
        const viewport = { start: 0, end: 10 };
        assert.strictEqual(mapXToTime(300, viewport, 200, 200), 0);
        assert.strictEqual(mapXToTime(-5, viewport, 200, 200), 0);
        assert.strictEqual(mapTimeToX(5, viewport, 200, 200), 200);
        assert.strictEqual(mapTimeToX(0, viewport, 200, 200), 200);
    });
});
