import * as assert from 'assert';
import type { TimelineItem } from '../../shared/timelineTypes.js';
import { collectMarkedLines } from '../../services/markerLines.js';

function makeItem(id: string, sourceLine?: number, sourceUri?: string): TimelineItem {
    return {
        id,
        label: id,
        lane: 'Lane',
        start: 0,
        end: 1,
        sourceLine,
        sourceUri
    };
}

function makeItemWithRawLine(id: string, sourceLine: unknown, sourceUri?: string): TimelineItem {
    return {
        id,
        label: id,
        lane: 'Lane',
        start: 0,
        end: 1,
        sourceLine: sourceLine as number | undefined,
        sourceUri
    };
}

suite('markerLines collectMarkedLines', () => {
    test('returns an empty map for empty items', () => {
        const result = collectMarkedLines([]);
        assert.ok(result instanceof Map);
        assert.strictEqual(result.size, 0);
        assert.strictEqual(collectMarkedLines([], 'file:///fallback.ts').size, 0);
    });

    test('groups unique lines per uri and sorts them numerically', () => {
        const items = [
            makeItem('a', 10, 'file:///a.ts'),
            makeItem('b', 2, 'file:///b.ts'),
            makeItem('c', 1, 'file:///a.ts'),
            makeItem('d', 2, 'file:///a.ts'),
            makeItem('e', 1, 'file:///a.ts'),
            makeItem('f', 10, 'file:///b.ts')
        ];
        const result = collectMarkedLines(items);
        assert.deepStrictEqual(Array.from(result.keys()), ['file:///a.ts', 'file:///b.ts']);
        assert.deepStrictEqual(result.get('file:///a.ts'), [1, 2, 10]);
        assert.deepStrictEqual(result.get('file:///b.ts'), [2, 10]);
    });

    test('keeps line one and filters invalid, negative, and non-finite lines', () => {
        const items = [
            makeItem('ok', 1, 'file:///a.ts'),
            makeItem('zero', 0, 'file:///a.ts'),
            makeItem('negative', -1, 'file:///a.ts'),
            makeItem('nan', NaN, 'file:///a.ts'),
            makeItem('infinite', Infinity, 'file:///a.ts'),
            makeItem('negativeInfinite', -Infinity, 'file:///a.ts'),
            makeItem('undefinedLine', undefined, 'file:///a.ts'),
            makeItemWithRawLine('stringLine', '3', 'file:///a.ts'),
            makeItemWithRawLine('nullLine', null, 'file:///a.ts'),
            makeItemWithRawLine('objectLine', {}, 'file:///a.ts')
        ];
        const result = collectMarkedLines(items);
        assert.deepStrictEqual(result.get('file:///a.ts'), [1]);
        assert.strictEqual(result.size, 1);
    });

    test('filters invalid lines even when a fallback uri is available', () => {
        const items = [
            makeItem('zero', 0),
            makeItem('negative', -5),
            makeItem('nan', NaN),
            makeItem('infinite', Infinity),
            makeItem('missing')
        ];
        const result = collectMarkedLines(items, 'file:///fallback.ts');
        assert.strictEqual(result.size, 0);
    });

    test('prefers item sourceUri over the fallback uri', () => {
        const items = [
            makeItem('a', 4, 'file:///item.ts'),
            makeItem('b', 2, 'file:///item.ts'),
            makeItem('fallbackOne', 7),
            makeItem('fallbackTwo', 3)
        ];
        const result = collectMarkedLines(items, 'file:///fallback.ts');
        assert.deepStrictEqual(result.get('file:///item.ts'), [2, 4]);
        assert.deepStrictEqual(result.get('file:///fallback.ts'), [3, 7]);
    });

    test('uses fallback for missing, empty, and whitespace-only item uris', () => {
        const items = [
            makeItem('missing', 1),
            makeItem('empty', 2, ''),
            makeItem('whitespace', 3, '   ')
        ];
        const result = collectMarkedLines(items, 'file:///fallback.ts');
        assert.strictEqual(result.size, 1);
        assert.deepStrictEqual(result.get('file:///fallback.ts'), [1, 2, 3]);
    });

    test('skips items without any usable uri', () => {
        const items = [
            makeItem('noUri', 1),
            makeItem('emptyUri', 2, ''),
            makeItem('whitespaceUri', 3, '   ')
        ];
        assert.strictEqual(collectMarkedLines(items).size, 0);
        assert.strictEqual(collectMarkedLines(items, '').size, 0);
        assert.strictEqual(collectMarkedLines(items, '   ').size, 0);
    });

    test('uses item sourceUri when no fallback is supplied', () => {
        const items = [makeItem('a', 5, 'file:///only.ts')];
        const result = collectMarkedLines(items);
        assert.deepStrictEqual(result.get('file:///only.ts'), [5]);
    });

    test('merges duplicate lines across items and keeps insertion order of uris', () => {
        const items = [
            makeItem('first', 9, 'file:///first.ts'),
            makeItem('second', 2, 'file:///second.ts'),
            makeItem('duplicateFirst', 9, 'file:///first.ts'),
            makeItem('duplicateSecond', 2, 'file:///second.ts')
        ];
        const result = collectMarkedLines(items);
        assert.deepStrictEqual(Array.from(result.keys()), ['file:///first.ts', 'file:///second.ts']);
        assert.deepStrictEqual(result.get('file:///first.ts'), [9]);
        assert.deepStrictEqual(result.get('file:///second.ts'), [2]);
    });

    test('returns a fresh map and fresh line arrays on every call', () => {
        const items = [makeItem('a', 3, 'file:///a.ts'), makeItem('b', 1, 'file:///a.ts')];
        const first = collectMarkedLines(items);
        const firstLines = first.get('file:///a.ts');
        if (firstLines === undefined) {
            assert.fail('expected lines for file:///a.ts');
        }
        firstLines.push(99);
        first.set('file:///injected.ts', [7]);
        first.delete('file:///a.ts');
        const second = collectMarkedLines(items);
        assert.notStrictEqual(first, second);
        assert.deepStrictEqual(second.get('file:///a.ts'), [1, 3]);
        assert.strictEqual(second.has('file:///injected.ts'), false);
    });
});
