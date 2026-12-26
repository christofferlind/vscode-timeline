import * as assert from 'assert';
import type { TimelineData, TimelineSourceKind } from '../../shared/timelineTypes.js';
import { SAMPLE_TRACE_ID, createSampleTrace } from '../../services/sampleTrace.js';
import { EMPTY_TIMELINE_ID, createEmptyTimelineData } from '../../services/emptyTimeline.js';
import {
    buildStatusTooltip,
    formatDataSubtitle,
    formatStatusBarText
} from '../../services/statusText.js';
import { normalizeTimelineData } from '../../services/dataValidation.js';

function createBaseData(): TimelineData {
    return {
        id: 'trace-1',
        title: 'Trace One',
        sourceKind: 'selection',
        sourceUri: 'file:///base.txt',
        domain: { start: 0, end: 10 },
        items: [
            {
                id: 'item-1',
                label: 'First',
                lane: 'Lane A',
                start: 1,
                end: 4,
                color: '#123456',
                category: 'Cat',
                sourceUri: 'file:///item.txt',
                sourceLine: 3
            },
            {
                id: 'item-2',
                label: 'Second',
                lane: 'Lane B',
                start: 5,
                end: 6
            }
        ]
    };
}

function createSinglePointData(): TimelineData {
    return {
        id: 'single',
        title: 'Single Trace',
        sourceKind: 'api',
        items: [
            {
                id: 'point-1',
                label: 'Point',
                lane: 'Events',
                start: 0,
                end: 1
            }
        ]
    };
}

suite('sampleTrace', () => {
    test('exports the sample trace id', () => {
        assert.strictEqual(SAMPLE_TRACE_ID, 'sample-trace');
    });

    test('creates the expected sample trace data', () => {
        const trace = createSampleTrace();
        assert.strictEqual(trace.id, SAMPLE_TRACE_ID);
        assert.strictEqual(trace.title, 'Sample Trace');
        assert.strictEqual(trace.sourceKind, 'sample');
        assert.deepStrictEqual(trace.domain, { start: 550e-9, end: 1600e-9 });
        assert.strictEqual(trace.sourceUri, undefined);

        const expectedItems = [
            { id: 'sample-1', label: 'Item 4', lane: 'Low Level', start: 560e-9, end: 600e-9, color: '#c9a227' },
            { id: 'sample-2', label: 'Item 5', lane: 'High Level', start: 625e-9, end: 785e-9, color: '#4f5fd6' },
            { id: 'sample-3', label: 'Item 2', lane: 'Low Level', start: 800e-9, end: 830e-9, color: '#3fa85f' },
            { id: 'sample-4', label: 'Item 7', lane: 'High Level', start: 840e-9, end: 915e-9, color: '#4f5fd6' },
            { id: 'sample-5', label: 'Item 3', lane: 'Low Level', start: 915e-9, end: 970e-9, color: '#9aa0a6' },
            { id: 'sample-6', label: 'Item 9', lane: 'High Level', start: 990e-9, end: 1090e-9, color: '#4f5fd6' },
            { id: 'sample-7', label: 'Item 12', lane: 'Low Level', start: 1095e-9, end: 1105e-9, color: '#c9a227' },
            { id: 'sample-8', label: 'Item 11', lane: 'Low Level', start: 1120e-9, end: 1145e-9, color: '#d64545' },
            { id: 'sample-9', label: 'Item 6', lane: 'High Level', start: 1160e-9, end: 1245e-9, color: '#4f5fd6' },
            { id: 'sample-10', label: 'Item 10', lane: 'Low Level', start: 1175e-9, end: 1205e-9, color: '#3fa85f' },
            { id: 'sample-11', label: 'Item 8', lane: 'System', start: 1210e-9, end: 1300e-9, color: '#7c5cbf' },
            { id: 'sample-12', label: 'Item 13', lane: 'Low Level', start: 1250e-9, end: 1290e-9, color: '#c9a227' },
            { id: 'sample-13', label: 'Item 14', lane: 'High Level', start: 1310e-9, end: 1420e-9, color: '#4f5fd6' },
            { id: 'sample-14', label: 'Item 1', lane: 'System', start: 1330e-9, end: 1375e-9, color: '#7c5cbf' },
            { id: 'sample-15', label: 'Item 15', lane: 'Low Level', start: 1440e-9, end: 1520e-9, color: '#9aa0a6' },
            { id: 'sample-16', label: 'Item 16', lane: 'System', start: 1485e-9, end: 1565e-9, color: '#7c5cbf' }
        ];

        assert.strictEqual(trace.items.length, 16);
        assert.deepStrictEqual(trace.items, expectedItems);
        for (let index = 1; index < trace.items.length; index += 1) {
            assert.ok(trace.items[index].start >= trace.items[index - 1].start);
        }
    });

    test('returns a fresh object graph on every call', () => {
        const first = createSampleTrace();
        const second = createSampleTrace();

        assert.notStrictEqual(first, second);
        assert.notStrictEqual(first.domain, second.domain);
        assert.notStrictEqual(first.items, second.items);
        assert.notStrictEqual(first.items[0], second.items[0]);

        const firstDomain = first.domain;
        if (firstDomain === undefined) {
            assert.fail('expected sample trace domain');
        }
        firstDomain.start = 0;
        first.items[0].label = 'Changed';
        first.items.push({
            id: 'extra',
            label: 'Extra',
            lane: 'Events',
            start: 0,
            end: 1
        });

        assert.strictEqual(second.title, 'Sample Trace');
        assert.deepStrictEqual(second.domain, { start: 550e-9, end: 1600e-9 });
        assert.strictEqual(second.items.length, 16);
        assert.strictEqual(second.items[0].label, 'Item 4');
    });
});

suite('emptyTimeline', () => {
    test('exports the empty timeline id', () => {
        assert.strictEqual(EMPTY_TIMELINE_ID, 'empty-timeline');
    });

    test('creates a fresh empty timeline without a domain', () => {
        const first = createEmptyTimelineData();
        const second = createEmptyTimelineData();

        assert.strictEqual(first.id, EMPTY_TIMELINE_ID);
        assert.strictEqual(first.title, 'Timeline');
        assert.strictEqual(first.sourceKind, 'empty');
        assert.deepStrictEqual(first.items, []);
        assert.strictEqual('domain' in first, false);
        assert.notStrictEqual(first, second);
        assert.notStrictEqual(first.items, second.items);
    });
});

suite('statusText', () => {
    test('formats status bar text without a range', () => {
        const data = createSampleTrace();
        assert.strictEqual(
            formatStatusBarText(data, null),
            '$(symbol-event) Timeline: 16 points'
        );
        assert.strictEqual(
            formatStatusBarText(createSinglePointData(), null),
            '$(symbol-event) Timeline: 1 point'
        );
    });

    test('formats status bar text with a range using inclusive overlap', () => {
        const data = createSampleTrace();
        assert.strictEqual(
            formatStatusBarText(data, { start: 560e-9, end: 600e-9 }),
            '$(symbol-event) Timeline: 1 of 16 points · 560.0 ns – 600.0 ns'
        );
        assert.strictEqual(
            formatStatusBarText(data, { start: 600e-9, end: 625e-9 }),
            '$(symbol-event) Timeline: 2 of 16 points · 600.0 ns – 625.0 ns'
        );
        assert.strictEqual(
            formatStatusBarText(data, { start: 0, end: 1e-9 }),
            '$(symbol-event) Timeline: 0 of 16 points · 0.0 ns – 1.0 ns'
        );
        assert.strictEqual(
            formatStatusBarText(createSinglePointData(), { start: 2, end: 3 }),
            '$(symbol-event) Timeline: 0 of 1 point · 2.0 s – 3.0 s'
        );
    });

    test('formats data subtitles for every source kind', () => {
        const base = createBaseData();
        assert.strictEqual(formatDataSubtitle({ ...base, sourceKind: 'sample' }), 'Sample trace');
        assert.strictEqual(formatDataSubtitle({ ...base, sourceKind: 'selection' }), 'Editor selection');
        assert.strictEqual(formatDataSubtitle({ ...base, sourceKind: 'api' }), 'Extension API');
        assert.strictEqual(formatDataSubtitle({ ...base, sourceKind: 'empty' }), 'No data');
        const unknown = { ...base, sourceKind: 'unknown' } as unknown as TimelineData;
        assert.strictEqual(formatDataSubtitle(unknown), 'Timeline');
    });

    test('builds a multi-line status tooltip without a range', () => {
        const data = createSampleTrace();
        const tooltip = buildStatusTooltip(data, null);
        const lines = tooltip.split('\n');

        assert.strictEqual(lines.length, 4);
        assert.strictEqual(lines[0], 'Sample Trace');
        assert.strictEqual(lines[1], 'Sample trace');
        assert.strictEqual(lines[2], '16 points');
        assert.strictEqual(lines[3], 'Click to focus the Timeline view.');
        assert.strictEqual(tooltip.includes('selected'), false);
    });

    test('builds a multi-line status tooltip with selection count and range', () => {
        const data = createSampleTrace();
        const tooltip = buildStatusTooltip(data, { start: 560e-9, end: 600e-9 });
        const lines = tooltip.split('\n');

        assert.strictEqual(lines.length, 5);
        assert.strictEqual(lines[0], 'Sample Trace');
        assert.strictEqual(lines[1], 'Sample trace');
        assert.strictEqual(lines[2], '16 points');
        assert.strictEqual(lines[3], '1 selected · 560.0 ns – 600.0 ns');
        assert.strictEqual(lines[4], 'Click to focus the Timeline view.');

        const emptySelection = buildStatusTooltip(data, { start: 0, end: 1e-9 });
        assert.ok(emptySelection.includes('0 selected · 0.0 ns – 1.0 ns'));
        assert.ok(emptySelection.includes('Click to focus the Timeline view.'));
    });

    test('uses singular point wording in status tooltips', () => {
        const data = createSinglePointData();
        const tooltip = buildStatusTooltip(data, { start: 0, end: 0.5 });
        const lines = tooltip.split('\n');

        assert.strictEqual(lines[0], 'Single Trace');
        assert.strictEqual(lines[1], 'Extension API');
        assert.strictEqual(lines[2], '1 point');
        assert.strictEqual(lines[3], '1 selected · 0.0 ns – 500.0 ms');
        assert.strictEqual(lines[4], 'Click to focus the Timeline view.');
    });
});

suite('statusText empty timeline', () => {
    test('formats status text and tooltip for the empty timeline', () => {
        const empty = createEmptyTimelineData();
        assert.strictEqual(formatStatusBarText(empty, null), '$(symbol-event) Timeline: 0 points');
        const tooltip = buildStatusTooltip(empty, null);
        assert.deepStrictEqual(tooltip.split('\n'), [
            'Timeline',
            'No data',
            '0 points',
            'Click to focus the Timeline view.'
        ]);
    });
});

suite('normalizeTimelineData', () => {
    test('normalizes valid data into a fresh copy', () => {
        const input = createBaseData();
        const normalized = normalizeTimelineData(input);

        assert.deepStrictEqual(normalized, input);
        assert.notStrictEqual(normalized, input);
        assert.notStrictEqual(normalized.domain, input.domain);
        assert.notStrictEqual(normalized.items, input.items);
        assert.notStrictEqual(normalized.items[0], input.items[0]);

        input.title = 'Changed';
        input.items[0].label = 'Changed item';
        input.items.push({
            id: 'extra',
            label: 'Extra',
            lane: 'Events',
            start: 20,
            end: 21
        });
        const inputDomain = input.domain;
        if (inputDomain !== undefined) {
            inputDomain.start = 99;
        }

        assert.strictEqual(normalized.title, 'Trace One');
        assert.deepStrictEqual(normalized.domain, { start: 0, end: 10 });
        assert.strictEqual(normalized.items.length, 2);
        assert.strictEqual(normalized.items[0].label, 'First');
    });

    test('applies defaults for missing fields', () => {
        const input = {
            id: '   ',
            title: '   ',
            sourceKind: 'unknown',
            items: []
        } as unknown as TimelineData;
        const normalized = normalizeTimelineData(input, {
            title: 'Fallback Title',
            sourceKind: 'sample',
            sourceUri: 'file:///fallback'
        });

        assert.strictEqual(normalized.id, 'timeline-data');
        assert.strictEqual(normalized.title, 'Fallback Title');
        assert.strictEqual(normalized.sourceKind, 'sample');
        assert.strictEqual(normalized.sourceUri, 'file:///fallback');
        assert.deepStrictEqual(normalized.items, []);
        assert.strictEqual('domain' in normalized, false);
    });

    test('falls back to built-in values when defaults are absent or invalid', () => {
        const input = {
            title: '',
            sourceKind: 'mystery',
            id: '   '
        } as unknown as TimelineData;
        const normalized = normalizeTimelineData(input);

        assert.strictEqual(normalized.id, 'timeline-data');
        assert.strictEqual(normalized.title, 'Timeline');
        assert.strictEqual(normalized.sourceKind, 'api');
        assert.strictEqual('sourceUri' in normalized, false);
        assert.strictEqual('domain' in normalized, false);
        assert.deepStrictEqual(normalized.items, []);

        const invalidDefaults = normalizeTimelineData(
            {} as unknown as TimelineData,
            {
                title: '   ',
                sourceKind: 'bogus' as unknown as TimelineSourceKind,
                sourceUri: '   '
            }
        );
        assert.strictEqual(invalidDefaults.id, 'timeline-data');
        assert.strictEqual(invalidDefaults.title, 'Timeline');
        assert.strictEqual(invalidDefaults.sourceKind, 'api');
        assert.strictEqual('sourceUri' in invalidDefaults, false);
        assert.deepStrictEqual(invalidDefaults, normalizeTimelineData({} as unknown as TimelineData));
    });

    test('prefers valid input fields over defaults', () => {
        const input = {
            id: 'real',
            title: 'Real',
            sourceKind: 'selection',
            sourceUri: 'file:///input',
            items: []
        } as unknown as TimelineData;
        const normalized = normalizeTimelineData(input, {
            title: 'Fallback',
            sourceKind: 'sample',
            sourceUri: 'file:///default'
        });

        assert.strictEqual(normalized.id, 'real');
        assert.strictEqual(normalized.title, 'Real');
        assert.strictEqual(normalized.sourceKind, 'selection');
        assert.strictEqual(normalized.sourceUri, 'file:///input');
    });

    test('copies the domain only when finite and ordered', () => {
        const input = createBaseData();
        const normalized = normalizeTimelineData(input);
        assert.deepStrictEqual(normalized.domain, { start: 0, end: 10 });
        assert.notStrictEqual(normalized.domain, input.domain);

        const invalidDomains: unknown[] = [
            { start: 5, end: 5 },
            { start: 8, end: 2 },
            { start: NaN, end: 8 },
            { start: 2, end: Infinity },
            { start: -Infinity, end: 8 },
            { start: '2', end: '8' },
            null,
            'domain',
            [0, 10]
        ];
        for (const domain of invalidDomains) {
            const malformed = { ...createBaseData(), domain } as unknown as TimelineData;
            const result = normalizeTimelineData(malformed);
            assert.strictEqual('domain' in result, false, `domain should be omitted for ${JSON.stringify(domain)}`);
        }
    });

    test('tolerates non-array items and skips malformed entries', () => {
        const invalidItemsValues: unknown[] = [undefined, null, 'nope', 42, { length: 1 }];
        for (const items of invalidItemsValues) {
            const input = { ...createBaseData(), items } as unknown as TimelineData;
            const normalized = normalizeTimelineData(input);
            assert.deepStrictEqual(normalized.items, []);
        }

        const entries = [
            null,
            'text',
            [1, 2],
            { start: 1 },
            { end: 2 },
            { start: NaN, end: 2 },
            { start: 1, end: Infinity },
            { start: '1', end: 2 },
            { start: 1, end: '2' },
            { label: 'Kept', start: 10, end: 5 },
            { label: 'Point', start: 20, end: 20, id: 'point' }
        ];
        const input = { ...createBaseData(), items: entries } as unknown as TimelineData;
        const normalized = normalizeTimelineData(input);

        assert.strictEqual(normalized.items.length, 2);
        assert.deepStrictEqual(normalized.items[0], {
            id: 'trace-1:1',
            label: 'Kept',
            lane: 'Events',
            start: 5,
            end: 10
        });
        assert.deepStrictEqual(normalized.items[1], {
            id: 'point',
            label: 'Point',
            lane: 'Events',
            start: 20,
            end: 20
        });
    });

    test('generates fallback labels, lanes, and ids with item numbering', () => {
        const input = {
            id: 'data',
            title: 'Title',
            sourceKind: 'api',
            items: [
                { start: 0, end: 1 },
                { id: '   ', label: '   ', lane: '   ', start: 2, end: 3 },
                { start: 4, end: 5 }
            ]
        } as unknown as TimelineData;
        const normalized = normalizeTimelineData(input);

        assert.deepStrictEqual(normalized.items.map((item) => item.id), ['data:1', 'data:2', 'data:3']);
        assert.deepStrictEqual(normalized.items.map((item) => item.label), ['Item 1', 'Item 2', 'Item 3']);
        assert.deepStrictEqual(normalized.items.map((item) => item.lane), ['Events', 'Events', 'Events']);
    });

    test('dedupes duplicate ids deterministically', () => {
        const input = {
            id: 'data',
            title: 'Title',
            sourceKind: 'api',
            items: [
                { id: 'dup', label: 'One', lane: 'Events', start: 0, end: 1 },
                { id: 'dup', label: 'Two', lane: 'Events', start: 2, end: 3 },
                { id: 'dup', label: 'Three', lane: 'Events', start: 4, end: 5 },
                { id: 'dup-2', label: 'Four', lane: 'Events', start: 6, end: 7 },
                { id: 'data:1', label: 'Five', lane: 'Events', start: 8, end: 9 }
            ]
        } as unknown as TimelineData;
        const normalized = normalizeTimelineData(input);

        assert.deepStrictEqual(normalized.items.map((item) => item.id), [
            'dup',
            'dup-2',
            'dup-3',
            'dup-2-2',
            'data:1'
        ]);
        const repeated = normalizeTimelineData(input);
        assert.deepStrictEqual(
            repeated.items.map((item) => item.id),
            normalized.items.map((item) => item.id)
        );

        const fallbackCollision = {
            id: 'data',
            title: 'Title',
            sourceKind: 'api',
            items: [
                { label: 'Fallback', start: 0, end: 1 },
                { id: 'data:1', label: 'Explicit', start: 2, end: 3 }
            ]
        } as unknown as TimelineData;
        const collisionResult = normalizeTimelineData(fallbackCollision);
        assert.deepStrictEqual(collisionResult.items.map((item) => item.id), ['data:1', 'data:1-2']);
    });

    test('copies only valid optional item fields', () => {
        const input = {
            id: 'data',
            title: 'Title',
            sourceKind: 'api',
            items: [
                {
                    id: 'a',
                    label: 'A',
                    lane: 'L',
                    start: 0,
                    end: 1,
                    color: '#fff',
                    category: '  Cat  ',
                    sourceUri: 'file:///a.ts',
                    sourceLine: 5
                },
                {
                    id: 'b',
                    label: 'B',
                    lane: 'L',
                    start: 2,
                    end: 3,
                    color: '   ',
                    category: 42,
                    sourceUri: '',
                    sourceLine: 0
                },
                {
                    id: 'c',
                    label: 'C',
                    lane: 'L',
                    start: 4,
                    end: 5,
                    color: 7,
                    category: 'Cat 2',
                    sourceUri: 'file:///c.ts',
                    sourceLine: 2.5
                },
                {
                    id: 'd',
                    label: 'D',
                    lane: 'L',
                    start: 6,
                    end: 7,
                    sourceLine: Infinity
                }
            ]
        } as unknown as TimelineData;
        const normalized = normalizeTimelineData(input);

        assert.deepStrictEqual(normalized.items[0], {
            id: 'a',
            label: 'A',
            lane: 'L',
            start: 0,
            end: 1,
            color: '#fff',
            category: 'Cat',
            sourceUri: 'file:///a.ts',
            sourceLine: 5
        });
        assert.deepStrictEqual(normalized.items[1], {
            id: 'b',
            label: 'B',
            lane: 'L',
            start: 2,
            end: 3
        });
        assert.deepStrictEqual(normalized.items[2], {
            id: 'c',
            label: 'C',
            lane: 'L',
            start: 4,
            end: 5,
            category: 'Cat 2',
            sourceUri: 'file:///c.ts'
        });
        assert.deepStrictEqual(normalized.items[3], {
            id: 'd',
            label: 'D',
            lane: 'L',
            start: 6,
            end: 7
        });
    });

    test('never throws on malformed runtime input', () => {
        const malformedInputs: unknown[] = [
            null,
            undefined,
            'text',
            42,
            [],
            { items: { start: 0 } }
        ];
        for (const input of malformedInputs) {
            const normalized = normalizeTimelineData(
                input as TimelineData,
                { title: 'Fallback', sourceKind: 'api' }
            );
            assert.strictEqual(normalized.id, 'timeline-data');
            assert.strictEqual(normalized.title, 'Fallback');
            assert.strictEqual(normalized.sourceKind, 'api');
            assert.deepStrictEqual(normalized.items, []);
            assert.strictEqual('domain' in normalized, false);
            assert.strictEqual('sourceUri' in normalized, false);
        }
    });
});
