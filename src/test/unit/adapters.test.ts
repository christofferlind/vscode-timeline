import * as assert from 'assert';
import { lineTraceAdapter } from '../../adapters/lineTraceAdapter.js';
import { jsonTraceAdapter } from '../../adapters/jsonTraceAdapter.js';
import { parseSelection } from '../../services/traceParser.js';
import type { ParsedTrace, TraceAdapter, TraceParseContext } from '../../adapters/traceAdapter.js';
import type { TimelineItem } from '../../shared/timelineTypes.js';

const NS = 1e-9;
const US = 1e-6;
const MS = 1e-3;

function assertClose(actual: number, expected: number): void {
    const tolerance = Math.max(Math.abs(expected) * 1e-12, 1e-18);
    assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${actual} to be close to ${expected}`);
}

function assertItem(item: TimelineItem, label: string, lane: string, start: number, end: number): void {
    assert.strictEqual(item.label, label);
    assert.strictEqual(item.lane, lane);
    assertClose(item.start, start);
    assertClose(item.end, end);
}

function requireItem(items: readonly TimelineItem[], index: number): TimelineItem {
    assert.ok(index >= 0 && index < items.length, `missing item at index ${index}`);
    return items[index];
}

function parseLines(text: string, context?: TraceParseContext): ParsedTrace {
    const parsed = lineTraceAdapter.parse(text, context);
    if (parsed === null) {
        assert.fail('expected line adapter to parse trace');
    }
    return parsed;
}

function parseJson(text: string, context?: TraceParseContext): ParsedTrace {
    const parsed = jsonTraceAdapter.parse(text, context);
    if (parsed === null) {
        assert.fail('expected JSON adapter to parse trace');
    }
    return parsed;
}

function requireParsed(result: ParsedTrace | null): ParsedTrace {
    if (result === null) {
        assert.fail('expected a parsed trace');
    }
    return result;
}

suite('lineTraceAdapter', () => {
    test('exposes adapter metadata', () => {
        assert.strictEqual(lineTraceAdapter.id, 'time-lines');
        assert.strictEqual(lineTraceAdapter.displayName, 'Timestamp lines');
    });

    test('parses the documented example formats', () => {
        const trace = parseLines([
            '600 ns Item 5',
            '600 - 720 ns Item 5',
            '[High Level] 840ns - 915ns Item 7',
            '- 1.1us to 1.15us [Low] Item 11',
            '700µs: [Bus] Setup',
            '0.5 ms - 1 ms Window',
            '600ns-720ns Foo'
        ].join('\n'));

        assert.strictEqual(trace.matchedLines, 7);
        assert.strictEqual(trace.items.length, 7);
        const point = requireItem(trace.items, 0);
        assert.strictEqual(point.id, 'selection:1');
        assert.strictEqual(point.sourceLine, 1);
        assert.strictEqual(point.start, point.end);
        assert.strictEqual('sourceUri' in point, false);
        assertItem(point, 'Item 5', 'Events', 600 * NS, 600 * NS);
        assertItem(requireItem(trace.items, 1), 'Item 5', 'Events', 600 * NS, 720 * NS);
        assertItem(requireItem(trace.items, 2), 'Item 7', 'High Level', 840 * NS, 915 * NS);
        assertItem(requireItem(trace.items, 3), 'Item 11', 'Low', 1.1 * US, 1.15 * US);
        assertItem(requireItem(trace.items, 4), 'Setup', 'Bus', 700 * US, 700 * US);
        assertItem(requireItem(trace.items, 5), 'Window', 'Events', 0.5 * MS, 1 * MS);
        assertItem(requireItem(trace.items, 6), 'Foo', 'Events', 600 * NS, 720 * NS);
    });

    test('parses supported range separators and compact forms', () => {
        const trace = parseLines([
            '10ns – 20ns En dash',
            '10ns — 20ns Em dash',
            '10ns .. 20ns Dot dot',
            '10ns to 20ns Lower to',
            '10ns TO 20ns Upper to',
            '10ns-20ns Compact hyphen',
            '10ns - 20ns Spaced hyphen',
            '10ns..20ns Compact dot',
            '10ns to 20us Mixed units',
            '600..720ns Inherited unit'
        ].join('\n'));

        assert.strictEqual(trace.items.length, 10);
        for (let index = 0; index < 8; index += 1) {
            const item = requireItem(trace.items, index);
            assertClose(item.start, 10 * NS);
            assertClose(item.end, 20 * NS);
        }
        assertItem(requireItem(trace.items, 8), 'Mixed units', 'Events', 10 * NS, 20 * US);
        assertItem(requireItem(trace.items, 9), 'Inherited unit', 'Events', 600 * NS, 720 * NS);
    });

    test('inherits missing units from the other token', () => {
        const trace = parseLines([
            '2 us - 3 Inherited micro',
            '10ns - 20 Inherited nano',
            '300 - 400 ms Inherited from second',
            '1 ms - 500 Inherited milli'
        ].join('\n'));

        const expectations: Array<[string, number, number]> = [
            ['Inherited micro', 2 * US, 3 * US],
            ['Inherited nano', 10 * NS, 20 * NS],
            ['Inherited from second', 300 * MS, 400 * MS],
            ['Inherited milli', 1 * MS, 500 * MS]
        ];
        assert.strictEqual(trace.items.length, expectations.length);
        expectations.forEach(([label, start, end], index) => {
            assertItem(requireItem(trace.items, index), label, 'Events', start, end);
        });
    });

    test('normalizes unit aliases, case, and number forms', () => {
        const trace = parseLines([
            '1 US Micro alias',
            '1 μs Greek mu',
            '1 µs Micro sign',
            '1 MS Milli',
            '1 S Second',
            '1 NS Nano',
            '1e-3 s Scientific',
            '.5 us Dot number',
            '+2 ms Plus number',
            '5. us Trailing dot'
        ].join('\n'));

        const expectedStarts = [1 * US, 1 * US, 1 * US, 1 * MS, 1, 1 * NS, 1e-3, 0.5 * US, 2 * MS, 5 * US];
        assert.strictEqual(trace.items.length, expectedStarts.length);
        expectedStarts.forEach((expected, index) => {
            assertClose(requireItem(trace.items, index).start, expected);
        });
    });

    test('swaps reversed ranges and keeps equal times as points', () => {
        const trace = parseLines([
            '720ns - 600ns Reversed',
            '600ns - 600ns Equal range',
            '1 ms - 500 us Reversed mixed',
            '-600ns Negative point',
            '800ns - 800ns Equal point',
            '-600ns - -720ns Negative range'
        ].join('\n'));

        assert.strictEqual(trace.items.length, 6);
        assertItem(requireItem(trace.items, 0), 'Reversed', 'Events', 600 * NS, 720 * NS);
        const equalRange = requireItem(trace.items, 1);
        assert.strictEqual(equalRange.start, equalRange.end);
        assertItem(equalRange, 'Equal range', 'Events', 600 * NS, 600 * NS);
        assertItem(requireItem(trace.items, 2), 'Reversed mixed', 'Events', 500 * US, 1 * MS);
        const negative = requireItem(trace.items, 3);
        assert.strictEqual(negative.start, negative.end);
        assertItem(negative, 'Negative point', 'Events', -600 * NS, -600 * NS);
        const equalPoint = requireItem(trace.items, 4);
        assert.strictEqual(equalPoint.start, equalPoint.end);
        assertItem(requireItem(trace.items, 5), 'Negative range', 'Events', -720 * NS, -600 * NS);
    });

    test('strips supported bullets only before time content', () => {
        const trace = parseLines([
            '- 10ns Dash',
            '* 20ns Star',
            '• 30ns Bullet',
            '> 40ns Angle',
            '- -50ns Negative bullet',
            '-600ns Negative direct',
            '600 - 720 ns Range keeps hyphen',
            '- hello 600ns'
        ].join('\n'));

        const expectedStarts = [10 * NS, 20 * NS, 30 * NS, 40 * NS, -50 * NS, -600 * NS];
        assert.strictEqual(trace.items.length, 7);
        expectedStarts.forEach((expected, index) => {
            assertClose(requireItem(trace.items, index).start, expected);
        });
        assertItem(requireItem(trace.items, 6), 'Range keeps hyphen', 'Events', 600 * NS, 720 * NS);
    });

    test('skips blank and comment lines and tracks source lines', () => {
        const trace = parseLines(
            '// comment\r\n# hash\r\n\r\n  600ns First  \r\n  // indented\r\n700ns Second\r\n',
            { baseLine: 10 }
        );
        assert.strictEqual(trace.matchedLines, 2);
        assert.strictEqual(trace.items.length, 2);
        const first = requireItem(trace.items, 0);
        assert.strictEqual(first.id, 'selection:13');
        assert.strictEqual(first.sourceLine, 13);
        assert.strictEqual(first.label, 'First');
        const second = requireItem(trace.items, 1);
        assert.strictEqual(second.id, 'selection:15');
        assert.strictEqual(second.sourceLine, 15);
        assert.strictEqual(second.label, 'Second');
    });

    test('numbers default labels by matched item index', () => {
        const trace = parseLines([
            '// comment',
            'not a time',
            '10ns',
            'bad line',
            '20ns - 30ns',
            '[Lane] 40ns'
        ].join('\n'));

        assert.strictEqual(trace.matchedLines, 3);
        assert.strictEqual(trace.items.length, 3);
        const first = requireItem(trace.items, 0);
        assert.strictEqual(first.label, 'Event 1');
        assert.strictEqual(first.lane, 'Events');
        assert.strictEqual(first.sourceLine, 3);
        assert.strictEqual(first.id, 'selection:3');
        const second = requireItem(trace.items, 1);
        assert.strictEqual(second.label, 'Event 2');
        assert.strictEqual(second.lane, 'Events');
        assert.strictEqual(second.sourceLine, 5);
        const third = requireItem(trace.items, 2);
        assert.strictEqual(third.label, 'Event 3');
        assert.strictEqual(third.lane, 'Lane');
        assert.strictEqual(third.sourceLine, 6);
    });

    test('extracts lanes and labels from bracket annotations', () => {
        const trace = parseLines([
            '[ Gamma ] 10ns Alpha label',
            '[Gamma] 20ns',
            '30ns [Beta] Beta label',
            '40ns [Delta]',
            '50ns | Pipe label',
            '60ns\tTabbed label',
            '70ns | [Zeta] Piped lane'
        ].join('\n'));

        const expectations: Array<[string, string]> = [
            ['Gamma', 'Alpha label'],
            ['Gamma', 'Event 2'],
            ['Beta', 'Beta label'],
            ['Delta', 'Event 4'],
            ['Events', 'Pipe label'],
            ['Events', 'Tabbed label'],
            ['Zeta', 'Piped lane']
        ];
        assert.strictEqual(trace.items.length, expectations.length);
        expectations.forEach(([lane, label], index) => {
            const item = requireItem(trace.items, index);
            assert.strictEqual(item.lane, lane);
            assert.strictEqual(item.label, label);
        });
    });

    test('applies context uri, baseLine, and idPrefix', () => {
        const trace = parseLines('10ns First\n20ns Second', {
            uri: 'file:///trace.txt',
            baseLine: 4,
            idPrefix: 'doc'
        });
        assert.strictEqual(trace.items.length, 2);
        const first = requireItem(trace.items, 0);
        assert.strictEqual(first.id, 'doc:4');
        assert.strictEqual(first.sourceLine, 4);
        assert.strictEqual(first.sourceUri, 'file:///trace.txt');
        const second = requireItem(trace.items, 1);
        assert.strictEqual(second.id, 'doc:5');
        assert.strictEqual(second.sourceLine, 5);
        assert.strictEqual(second.sourceUri, 'file:///trace.txt');
    });

    test('omits sourceUri when the context does not provide one', () => {
        const item = requireItem(parseLines('10ns First').items, 0);
        assert.strictEqual(item.id, 'selection:1');
        assert.strictEqual('sourceUri' in item, false);
    });

    test('returns null when no line contains a valid time trace', () => {
        const invalidTexts = [
            '', '  \n\t', '// 600ns Comment\n# 700ns Hash', 'Item 600ns',
            '600 - 720 No unit', '600 Foo', '600 parsecs Foo', '600 seconds Foo',
            '1e999ns Overflow', '- hello 600ns'
        ];
        for (const text of invalidTexts) {
            assert.strictEqual(lineTraceAdapter.parse(text), null, `expected null for ${JSON.stringify(text)}`);
        }
    });
});

suite('jsonTraceAdapter', () => {
    test('exposes adapter metadata', () => {
        assert.strictEqual(jsonTraceAdapter.id, 'json-items');
        assert.strictEqual(jsonTraceAdapter.displayName, 'JSON items');
    });

    test('parses array entries and copies fields', () => {
        const text = JSON.stringify([
            { label: 'Task A', lane: 'High', color: '#4f5fd6', start: '10ns', end: '20ns' },
            { label: 'Task B', lane: 'Low', start: '1 us', end: '2.5 us' },
            { label: 'Point', start: '100 ms' }
        ]);
        const trace = parseJson(text, { uri: 'file:///data.json', idPrefix: 'doc' });

        assert.strictEqual(trace.matchedLines, 3);
        assert.strictEqual(trace.items.length, 3);
        const first = requireItem(trace.items, 0);
        assert.strictEqual(first.id, 'doc:json:0');
        assert.strictEqual(first.color, '#4f5fd6');
        assert.strictEqual(first.sourceUri, 'file:///data.json');
        assert.strictEqual('sourceLine' in first, false);
        assertItem(first, 'Task A', 'High', 10 * NS, 20 * NS);
        const second = requireItem(trace.items, 1);
        assert.strictEqual(second.id, 'doc:json:1');
        assert.strictEqual('color' in second, false);
        assert.strictEqual(second.sourceUri, 'file:///data.json');
        assertItem(second, 'Task B', 'Low', 1 * US, 2.5 * US);
        const point = requireItem(trace.items, 2);
        assert.strictEqual(point.id, 'doc:json:2');
        assert.strictEqual('color' in point, false);
        assert.strictEqual(point.start, point.end);
        assertItem(point, 'Point', 'Events', 100 * MS, 100 * MS);
    });

    test('accepts a wrapped items array and applies defaults', () => {
        const text = `  \n${JSON.stringify({
            items: [
                { start: '10ns', end: '30ns' },
                { label: '  ', lane: '   ', color: '   ', start: '40ns', end: '50ns' }
            ]
        })}\n  `;
        const trace = parseJson(text);

        assert.strictEqual(trace.matchedLines, 2);
        const first = requireItem(trace.items, 0);
        assert.strictEqual(first.id, 'selection:json:0');
        assert.strictEqual(first.lane, 'Events');
        assert.strictEqual('color' in first, false);
        assert.strictEqual('sourceUri' in first, false);
        assert.strictEqual(first.label, 'Item 1');
        const second = requireItem(trace.items, 1);
        assert.strictEqual(second.id, 'selection:json:1');
        assert.strictEqual(second.lane, 'Events');
        assert.strictEqual('color' in second, false);
        assert.strictEqual('sourceUri' in second, false);
        assert.strictEqual(second.label, 'Item 2');
    });

    test('inherits the start unit for end, accepts aliases, and swaps ranges', () => {
        const trace = parseJson(JSON.stringify([
            { label: 'Inherit micro', start: '2 us', end: '5' },
            { label: 'Explicit milli', start: '2 us', end: '1 ms' },
            { label: 'Reversed', start: '500ns', end: '100ns' },
            { label: 'Equal', start: '700ns', end: '700ns' },
            { label: 'Scientific', start: '1e-3 s', end: '2e-3' },
            { label: 'Compact unit', start: '1MS' },
            { label: 'Greek mu', start: '1 μs', end: '2' }
        ]));

        const expectations: Array<[string, number, number]> = [
            ['Inherit micro', 2 * US, 5 * US],
            ['Explicit milli', 2 * US, 1 * MS],
            ['Reversed', 100 * NS, 500 * NS],
            ['Equal', 700 * NS, 700 * NS],
            ['Scientific', 1e-3, 2e-3],
            ['Compact unit', 1 * MS, 1 * MS],
            ['Greek mu', 1 * US, 2 * US]
        ];
        assert.strictEqual(trace.items.length, expectations.length);
        expectations.forEach(([label, start, end], index) => {
            const item = requireItem(trace.items, index);
            assert.strictEqual(item.label, label);
            assertClose(item.start, start);
            assertClose(item.end, end);
        });
        const equal = requireItem(trace.items, 3);
        assert.strictEqual(equal.start, equal.end);
    });

    test('skips invalid entries while preserving original indices', () => {
        const text = JSON.stringify([
            null,
            'text',
            { start: 'no-unit' },
            { end: '20ns' },
            { start: 'bad' },
            { start: 10 },
            { start: '10ns', end: 'bad' },
            { start: '10ns', end: null },
            { start: '10ns', end: 20 },
            { start: '10', end: '20ns' },
            [1, 2],
            { label: 'Valid', start: '15ns', end: '25ns' }
        ]);
        const trace = parseJson(text);

        assert.strictEqual(trace.items.length, 1);
        assert.strictEqual(trace.matchedLines, 1);
        const item = requireItem(trace.items, 0);
        assert.strictEqual(item.id, 'selection:json:11');
        assertItem(item, 'Valid', 'Events', 15 * NS, 25 * NS);
    });

    test('numbers fallback labels by accepted items', () => {
        const trace = parseJson(JSON.stringify([
            null,
            { start: '10ns' },
            { start: '20ns' },
            { label: 'Named', start: '30ns' }
        ]));

        assert.strictEqual(trace.items.length, 3);
        assert.deepStrictEqual(trace.items.map((item) => item.id), [
            'selection:json:1', 'selection:json:2', 'selection:json:3'
        ]);
        assert.deepStrictEqual(trace.items.map((item) => item.label), [
            'Item 1', 'Item 2', 'Named'
        ]);
    });

    test('ignores invalid optional fields and uses fallbacks', () => {
        const trace = parseJson(JSON.stringify([
            { label: 42, lane: 7, color: 123, start: '10ns' }
        ]));
        const item = requireItem(trace.items, 0);
        assertItem(item, 'Item 1', 'Events', 10 * NS, 10 * NS);
        assert.strictEqual('color' in item, false);
        assert.strictEqual('sourceLine' in item, false);
    });

    test('returns null for non-trace JSON and invalid input', () => {
        const invalidTexts = [
            '', '   ', 'not json', '{"items": "nope"}', '{"other": []}',
            '{"items": []}', '[]', 'null', '42', '"text"',
            '[{"start":"bad"}]', '[{"label":"No start"}]'
        ];
        for (const text of invalidTexts) {
            assert.strictEqual(jsonTraceAdapter.parse(text), null, `expected null for ${JSON.stringify(text)}`);
        }
    });
});

suite('parseSelection', () => {
    test('returns null for blank text without calling adapters', () => {
        let calls = 0;
        const countingAdapter: TraceAdapter = {
            id: 'count', displayName: 'Count',
            parse() { calls += 1; return null; }
        };
        assert.strictEqual(parseSelection('', {}, [countingAdapter]), null);
        assert.strictEqual(parseSelection('   \n\t  ', {}, [countingAdapter]), null);
        assert.strictEqual(calls, 0);
    });

    test('parses JSON and timestamp lines with the default adapters', () => {
        const jsonTrace = requireParsed(
            parseSelection(
                JSON.stringify([{ label: 'Json item', start: '10ns', end: '20ns' }]),
                { uri: 'file:///json' }
            )
        );
        const jsonItem = requireItem(jsonTrace.items, 0);
        assert.strictEqual(jsonItem.id, 'selection:json:0');
        assert.strictEqual(jsonItem.sourceUri, 'file:///json');
        assert.strictEqual(jsonItem.label, 'Json item');
        const lineTrace = requireParsed(
            parseSelection('// comment\n15ns Line item', { baseLine: 3, idPrefix: 'doc' })
        );
        const lineItem = requireItem(lineTrace.items, 0);
        assert.strictEqual(lineItem.id, 'doc:4');
        assert.strictEqual(lineItem.sourceLine, 4);
        assert.strictEqual(lineItem.label, 'Line item');
    });

    test('falls back from JSON to line parsing', () => {
        const parsed = requireParsed(parseSelection('[broken json\n25ns Fallback line'));
        assert.strictEqual(parsed.items.length, 1);
        const item = requireItem(parsed.items, 0);
        assert.strictEqual(item.id, 'selection:2');
        assert.strictEqual(item.sourceLine, 2);
        assert.strictEqual(item.label, 'Fallback line');
    });

    test('returns the first non-empty adapter result and skips failures', () => {
        const calls: string[] = [];
        const emptyAdapter: TraceAdapter = {
            id: 'empty', displayName: 'Empty',
            parse() { calls.push('empty'); return { items: [], matchedLines: 0 }; }
        };
        const throwingAdapter: TraceAdapter = {
            id: 'throwing', displayName: 'Throwing',
            parse() { calls.push('throwing'); throw new Error('adapter failure'); }
        };
        const firstAdapter: TraceAdapter = {
            id: 'first', displayName: 'First',
            parse() {
                calls.push('first');
                return { items: [{ id: 'first', label: 'First', lane: 'Events', start: 0, end: 1 }], matchedLines: 1 };
            }
        };
        const secondAdapter: TraceAdapter = {
            id: 'second', displayName: 'Second',
            parse() {
                calls.push('second');
                return { items: [{ id: 'second', label: 'Second', lane: 'Events', start: 0, end: 1 }], matchedLines: 1 };
            }
        };

        const parsed = requireParsed(
            parseSelection('raw text', {}, [emptyAdapter, throwingAdapter, firstAdapter, secondAdapter])
        );
        assert.strictEqual(requireItem(parsed.items, 0).id, 'first');
        assert.deepStrictEqual(calls, ['empty', 'throwing', 'first']);
    });

    test('returns null when every adapter returns no items or throws', () => {
        const emptyAdapter: TraceAdapter = {
            id: 'empty', displayName: 'Empty',
            parse() { return { items: [], matchedLines: 0 }; }
        };
        const throwingAdapter: TraceAdapter = {
            id: 'throwing', displayName: 'Throwing',
            parse() { throw new Error('adapter failure'); }
        };
        const nullAdapter: TraceAdapter = {
            id: 'null', displayName: 'Null',
            parse() { return null; }
        };

        assert.strictEqual(parseSelection('some text', {}, [emptyAdapter, throwingAdapter, nullAdapter]), null);
        assert.strictEqual(parseSelection('some text', {}, []), null);
        assert.strictEqual(parseSelection('not a trace'), null);
    });

    test('passes raw text and context to custom adapters', () => {
        let receivedText = '';
        let receivedContext: TraceParseContext | undefined;
        const captureAdapter: TraceAdapter = {
            id: 'capture', displayName: 'Capture',
            parse(text, context) { receivedText = text; receivedContext = context; return null; }
        };

        const parsed = parseSelection('  hello  ', { idPrefix: 'custom' }, [captureAdapter]);
        assert.strictEqual(parsed, null);
        assert.strictEqual(receivedText, '  hello  ');
        assert.deepStrictEqual(receivedContext, { idPrefix: 'custom' });
    });

    test('respects an explicit adapter list instead of defaults', () => {
        const jsonText = JSON.stringify([{ label: 'Only JSON', start: '10ns' }]);
        assert.strictEqual(parseSelection(jsonText, {}, [lineTraceAdapter]), null);
        const parsed = requireParsed(parseSelection(jsonText, {}, [jsonTraceAdapter]));
        assert.strictEqual(requireItem(parsed.items, 0).label, 'Only JSON');
    });
});
