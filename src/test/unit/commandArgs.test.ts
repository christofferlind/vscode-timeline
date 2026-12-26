import * as assert from 'assert';
import { extractItemId } from '../../services/commandArgs.js';

suite('commandArgs extractItemId', () => {
    test('accepts string arguments and itemId context objects', () => {
        assert.strictEqual(extractItemId('item-1'), 'item-1');
        assert.strictEqual(extractItemId('  item-1  '), 'item-1');
        assert.strictEqual(extractItemId({ itemId: 'item-2' }), 'item-2');
        assert.strictEqual(
            extractItemId({ itemId: 'item-3', webview: 'vscodeTimeline.timelineView' }),
            'item-3'
        );
    });

    test('rejects missing, blank, and malformed arguments', () => {
        const invalid: unknown[] = [
            undefined,
            null,
            '',
            '   ',
            42,
            true,
            [],
            {},
            { itemId: '' },
            { itemId: 42 },
            { itemId: null },
            { itemId: {} },
            { itemId: ['item-1'] }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(extractItemId(candidate), null, JSON.stringify(candidate));
        }
    });
});
