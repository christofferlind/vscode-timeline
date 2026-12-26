import * as assert from 'assert';
import type { ParsedTime, TimeUnit } from '../../shared/timeMath.js';
import {
    UNIT_SECONDS,
    chooseTimeUnit,
    formatTime,
    formatTimeRange,
    niceTicks,
    parseTimeString,
    parseTimeToken,
    toUnit
} from '../../shared/timeMath.js';

function assertApprox(actual: number, expected: number, tolerance = 1e-12): void {
    const scale = Math.max(1, Math.abs(actual), Math.abs(expected));
    assert.ok(
        Math.abs(actual - expected) <= scale * tolerance,
        `expected ${actual} to be within ${tolerance} of ${expected}`
    );
}

function expectToken(text: string, defaultUnit?: TimeUnit): ParsedTime {
    const parsed = parseTimeToken(text, defaultUnit);
    if (parsed === null) {
        assert.fail(`expected "${text}" to parse`);
    }
    return parsed;
}

function assertTicks(actual: number[], expected: number[], tolerance = 1e-12): void {
    assert.strictEqual(actual.length, expected.length, `expected ${expected.length} ticks, got ${actual.length}`);
    for (let index = 0; index < expected.length; index += 1) {
        assertApprox(actual[index], expected[index], tolerance);
    }
}

suite('timeMath parseTimeToken and parseTimeString', () => {
    test('exposes unit second conversions', () => {
        assert.strictEqual(UNIT_SECONDS.ns, 1e-9);
        assert.strictEqual(UNIT_SECONDS['µs'], 1e-6);
        assert.strictEqual(UNIT_SECONDS.ms, 1e-3);
        assert.strictEqual(UNIT_SECONDS.s, 1);
    });

    test('parses every supported unit into canonical form', () => {
        assert.deepStrictEqual(parseTimeToken('1ns'), { value: 1, unit: 'ns' });
        assert.deepStrictEqual(parseTimeToken('2us'), { value: 2, unit: 'µs' });
        assert.deepStrictEqual(parseTimeToken('3µs'), { value: 3, unit: 'µs' });
        assert.deepStrictEqual(parseTimeToken('4μs'), { value: 4, unit: 'µs' });
        assert.deepStrictEqual(parseTimeToken('5ms'), { value: 5, unit: 'ms' });
        assert.deepStrictEqual(parseTimeToken('6s'), { value: 6, unit: 's' });
    });

    test('matches units case-insensitively', () => {
        assert.deepStrictEqual(parseTimeToken('1NS'), { value: 1, unit: 'ns' });
        assert.deepStrictEqual(parseTimeToken('2US'), { value: 2, unit: 'µs' });
        assert.deepStrictEqual(parseTimeToken('3µS'), { value: 3, unit: 'µs' });
        assert.deepStrictEqual(parseTimeToken('4μS'), { value: 4, unit: 'µs' });
        assert.deepStrictEqual(parseTimeToken('5MS'), { value: 5, unit: 'ms' });
        assert.deepStrictEqual(parseTimeToken('6S'), { value: 6, unit: 's' });
        assert.deepStrictEqual(parseTimeToken('7ΜS'), { value: 7, unit: 'µs' });
    });

    test('accepts whitespace around and between number and unit', () => {
        assert.deepStrictEqual(parseTimeToken('  12.5 ms  '), { value: 12.5, unit: 'ms' });
        assert.deepStrictEqual(parseTimeToken('\t3\tµs\n'), { value: 3, unit: 'µs' });
        assert.deepStrictEqual(parseTimeToken(' 4 s'), { value: 4, unit: 's' });
    });

    test('parses decimal and scientific notation', () => {
        assert.deepStrictEqual(parseTimeToken('.5ms'), { value: 0.5, unit: 'ms' });
        assert.deepStrictEqual(parseTimeToken('5.ms'), { value: 5, unit: 'ms' });
        assert.deepStrictEqual(parseTimeToken('+1.5e-2 ms'), { value: 0.015, unit: 'ms' });
        assert.deepStrictEqual(parseTimeToken('-2E3 ns'), { value: -2000, unit: 'ns' });
        assert.deepStrictEqual(parseTimeToken('1e3s'), { value: 1000, unit: 's' });
        assert.deepStrictEqual(parseTimeToken('1e-3 s'), { value: 0.001, unit: 's' });
    });

    test('uses the default unit only when the token has no unit', () => {
        assert.deepStrictEqual(parseTimeToken('42', 'ms'), { value: 42, unit: 'ms' });
        assert.deepStrictEqual(parseTimeToken(' 1.5 ', 's'), { value: 1.5, unit: 's' });
        assert.deepStrictEqual(parseTimeToken('-3', 'ns'), { value: -3, unit: 'ns' });
        assert.deepStrictEqual(parseTimeToken('42s', 'ms'), { value: 42, unit: 's' });
        assert.deepStrictEqual(parseTimeToken('2us', 'ms'), { value: 2, unit: 'µs' });
    });

    test('returns null when a token has no unit and no default unit', () => {
        assert.strictEqual(parseTimeToken('42'), null);
        assert.strictEqual(parseTimeToken('42', undefined), null);
        assert.strictEqual(parseTimeToken('1e3'), null);
    });

    test('returns null for invalid and empty tokens', () => {
        const invalidTokens = [
            '',
            '   ',
            'ms',
            'abc',
            '1ms2',
            '1 mss',
            '1.2.3s',
            '1e',
            '1e+',
            '1e+s',
            'NaN',
            'Infinity',
            '--1s',
            '1..2ms',
            '1/2s',
            '1,s',
            '1 m s',
            '0x10ms'
        ];
        for (const token of invalidTokens) {
            assert.strictEqual(parseTimeToken(token), null, `expected "${token}" to be rejected`);
            assert.strictEqual(parseTimeToken(token, 'ms'), null, `expected "${token}" to be rejected`);
        }
    });

    test('rejects values that overflow to non-finite numbers', () => {
        assert.strictEqual(parseTimeToken('1e999s'), null);
        assert.strictEqual(parseTimeToken('-1e999ms'), null);
        assert.strictEqual(parseTimeToken('1e309ns'), null);
    });

    test('preserves negative values and negative zero', () => {
        assert.deepStrictEqual(parseTimeToken('-15ns'), { value: -15, unit: 'ns' });
        assert.deepStrictEqual(parseTimeToken('0s'), { value: 0, unit: 's' });
        const negativeZero = expectToken('-0ms');
        assert.ok(Object.is(negativeZero.value, -0));
        assert.strictEqual(negativeZero.unit, 'ms');
    });

    test('converts parsed tokens to seconds for every unit', () => {
        assertApprox(parseTimeString('1ns') as number, 1e-9);
        assertApprox(parseTimeString('1us') as number, 1e-6);
        assertApprox(parseTimeString('1µs') as number, 1e-6);
        assertApprox(parseTimeString('1μs') as number, 1e-6);
        assertApprox(parseTimeString('1ms') as number, 1e-3);
        assertApprox(parseTimeString('1s') as number, 1);
    });

    test('converts decimal, scientific, negative, and defaulted tokens', () => {
        assertApprox(parseTimeString('2.5ms') as number, 0.0025);
        assertApprox(parseTimeString('1.5e2 us') as number, 1.5e-4);
        assertApprox(parseTimeString('-500µs') as number, -5e-4);
        assertApprox(parseTimeString('42', 'ms') as number, 0.042);
        assertApprox(parseTimeString('42s', 'ms') as number, 42);
        assert.strictEqual(parseTimeString('0ms'), 0);
    });

    test('parseTimeString returns null for invalid or unitless tokens', () => {
        assert.strictEqual(parseTimeString(''), null);
        assert.strictEqual(parseTimeString('abc'), null);
        assert.strictEqual(parseTimeString('42'), null);
        assert.strictEqual(parseTimeString('1e999s'), null);
        assert.strictEqual(parseTimeString('1foo'), null);
    });
});

suite('timeMath units and formatting', () => {
    test('chooses units at exact thresholds', () => {
        const cases: Array<[number, TimeUnit]> = [
            [0, 'ns'],
            [1e-9, 'ns'],
            [999e-9, 'ns'],
            [1e-6, 'µs'],
            [1.5e-6, 'µs'],
            [999e-6, 'µs'],
            [1e-3, 'ms'],
            [0.5, 'ms'],
            [0.999999, 'ms'],
            [1, 's'],
            [3600, 's']
        ];
        for (const [seconds, expected] of cases) {
            assert.strictEqual(chooseTimeUnit(seconds), expected, `unit for ${seconds}`);
        }
    });

    test('uses magnitude for negative values and just-below boundaries', () => {
        assert.strictEqual(chooseTimeUnit(9.999e-7), 'ns');
        assert.strictEqual(chooseTimeUnit(9.999e-4), 'µs');
        assert.strictEqual(chooseTimeUnit(0.9999999), 'ms');
        assert.strictEqual(chooseTimeUnit(-500e-9), 'ns');
        assert.strictEqual(chooseTimeUnit(-1e-6), 'µs');
        assert.strictEqual(chooseTimeUnit(-1e-3), 'ms');
        assert.strictEqual(chooseTimeUnit(-2), 's');
    });

    test('converts seconds to each unit', () => {
        assertApprox(toUnit(1, 'ns'), 1e9);
        assertApprox(toUnit(1, 'µs'), 1e6);
        assertApprox(toUnit(1, 'ms'), 1e3);
        assert.strictEqual(toUnit(1, 's'), 1);
        assertApprox(toUnit(5e-6, 'µs'), 5);
        assertApprox(toUnit(1e-3, 'ns'), 1e6);
        assert.strictEqual(toUnit(0, 'ms'), 0);
        assertApprox(toUnit(-2e-3, 'ms'), -2);
    });

    test('formats non-finite values as an em dash', () => {
        assert.strictEqual(formatTime(NaN), '—');
        assert.strictEqual(formatTime(Infinity), '—');
        assert.strictEqual(formatTime(-Infinity), '—');
        assert.strictEqual(formatTime(Number.NaN, 4), '—');
    });

    test('formats values across ns, µs, ms, and s boundaries', () => {
        assert.strictEqual(formatTime(0), '0.0 ns');
        assert.strictEqual(formatTime(1e-9), '1.0 ns');
        assert.strictEqual(formatTime(550e-9), '550.0 ns');
        assert.strictEqual(formatTime(999e-9), '999.0 ns');
        assert.strictEqual(formatTime(1e-6), '1.0 µs');
        assert.strictEqual(formatTime(2.5e-6), '2.5 µs');
        assert.strictEqual(formatTime(1150e-9), '1.2 µs');
        assert.strictEqual(formatTime(999e-6), '999.0 µs');
        assert.strictEqual(formatTime(1e-3), '1.0 ms');
        assert.strictEqual(formatTime(0.0025), '2.5 ms');
        assert.strictEqual(formatTime(0.999), '999.0 ms');
        assert.strictEqual(formatTime(1), '1.0 s');
        assert.strictEqual(formatTime(12.34), '12.3 s');
    });

    test('formats negative values using magnitude-based units', () => {
        assert.strictEqual(formatTime(-500e-9), '-500.0 ns');
        assert.strictEqual(formatTime(-1e-3), '-1.0 ms');
        assert.strictEqual(formatTime(-2.5), '-2.5 s');
    });

    test('clamps decimals to the range zero through nine', () => {
        assert.strictEqual(formatTime(1.23456, 0), '1 s');
        assert.strictEqual(formatTime(1.23456, 2), '1.23 s');
        assert.strictEqual(formatTime(1.23456, 4), '1.2346 s');
        assert.strictEqual(formatTime(1.23456, 9), '1.234560000 s');
        assert.strictEqual(formatTime(1.23456, 20), formatTime(1.23456, 9));
        assert.strictEqual(formatTime(1.55, -1), '2 s');
        assert.strictEqual(formatTime(1.23456, 2.9), '1.23 s');
        assert.strictEqual(formatTime(1.9, 0.9), '2 s');
    });

    test('formats ranges with an en dash', () => {
        assert.strictEqual(formatTimeRange(550e-9, 1150e-9), '550.0 ns – 1.2 µs');
        assert.strictEqual(formatTimeRange(0, 1, 2), '0.00 ns – 1.00 s');
        assert.strictEqual(formatTimeRange(1.234, 5.678, 2), '1.23 s – 5.68 s');
        assert.strictEqual(formatTimeRange(-1e-3, 2e-3), '-1.0 ms – 2.0 ms');
    });

    test('formats ranges with non-finite endpoints', () => {
        assert.strictEqual(formatTimeRange(NaN, 1), '— – 1.0 s');
        assert.strictEqual(formatTimeRange(0, Infinity), '0.0 ns – —');
        assert.strictEqual(formatTimeRange(-Infinity, NaN), '— – —');
    });
});

suite('timeMath niceTicks', () => {
    test('produces 100ns steps for the sample nanosecond range', () => {
        const ticks = niceTicks(550e-9, 1150e-9, 6);
        const expected = [600e-9, 700e-9, 800e-9, 900e-9, 1000e-9, 1100e-9];
        assertTicks(ticks, expected, 1e-9);
        for (const tick of ticks) {
            assert.ok(tick >= 550e-9);
            assert.ok(tick <= 1150e-9);
        }
    });

    test('uses 1, 2, and 5 step multipliers', () => {
        assertTicks(niceTicks(0, 5, 5), [0, 1, 2, 3, 4, 5]);
        assertTicks(niceTicks(0, 10, 5), [0, 2, 4, 6, 8, 10]);
        assertTicks(niceTicks(0, 25, 5), [0, 5, 10, 15, 20, 25]);
    });

    test('aligns ticks to multiples of the step on positive ranges', () => {
        const ticks = niceTicks(3, 23, 5);
        assertTicks(ticks, [5, 10, 15, 20]);
        for (const tick of ticks) {
            assert.ok(tick >= 3);
            assert.ok(tick <= 23);
        }
    });

    test('aligns ticks to multiples of the step on negative ranges', () => {
        const ticks = niceTicks(-12, 8, 4);
        assertTicks(ticks, [-10, -5, 0, 5]);
        for (const tick of ticks) {
            assert.ok(tick >= -12);
            assert.ok(tick <= 8);
        }
    });

    test('includes exact end boundaries and excludes non-multiples', () => {
        assertTicks(niceTicks(0, 100, 5), [0, 20, 40, 60, 80, 100]);
        assertTicks(niceTicks(0, 11, 5), [0, 5, 10]);
    });

    test('uses a default target count of six', () => {
        assertTicks(niceTicks(0, 60), [0, 10, 20, 30, 40, 50, 60]);
    });

    test('normalizes degenerate ranges to a single finite start tick', () => {
        assert.deepStrictEqual(niceTicks(5, 5), [5]);
        assert.deepStrictEqual(niceTicks(10, 0), [10]);
    });

    test('handles non-finite bounds', () => {
        assert.deepStrictEqual(niceTicks(NaN, 5), []);
        assert.deepStrictEqual(niceTicks(Infinity, 5), []);
        assert.deepStrictEqual(niceTicks(NaN, Infinity), []);
        assert.deepStrictEqual(niceTicks(5, NaN), [5]);
        assert.deepStrictEqual(niceTicks(5, Infinity), [5]);
        assert.deepStrictEqual(niceTicks(-5, -Infinity), [-5]);
    });

    test('coerces target counts below two and floors fractional counts', () => {
        assertTicks(niceTicks(0, 10, 0), [0, 10]);
        assertTicks(niceTicks(0, 10, -5), [0, 10]);
        assertTicks(niceTicks(0, 10, 1.9), [0, 10]);
        assertTicks(niceTicks(0, 10, 2.9), [0, 5, 10]);
    });

    test('falls back to the default target count for non-finite target counts', () => {
        assertTicks(niceTicks(0, 10, NaN), [0, 2, 4, 6, 8, 10]);
        assertTicks(niceTicks(0, 10, Infinity), [0, 2, 4, 6, 8, 10]);
        assertTicks(niceTicks(0, 10, -Infinity), [0, 2, 4, 6, 8, 10]);
    });

    test('returns finite bounded ticks for overflowing spans and extreme inputs', () => {
        assert.deepStrictEqual(niceTicks(-1e308, 1e308, 6), [-1e308]);
        assert.deepStrictEqual(niceTicks(0, Number.MIN_VALUE, Number.MAX_VALUE), [0]);
        assert.deepStrictEqual(niceTicks(0, 1.7e308, 1), [0]);
        assert.deepStrictEqual(niceTicks(0, Number.MAX_VALUE, 2), [0, 1e308]);
        const cases = [niceTicks(-1e308, 1e308, 6), niceTicks(0, Number.MAX_VALUE, 2)];
        for (const ticks of cases) {
            assert.ok(ticks.length > 0 && ticks.length < 1000);
            for (const tick of ticks) {
                assert.ok(Number.isFinite(tick));
            }
        }
    });

    test('still returns finite ticks for ordinary finite ranges', () => {
        assertTicks(niceTicks(0, 10, 5), [0, 2, 4, 6, 8, 10]);
    });

    test('bounds very large target counts to 1000 ticks', () => {
        const ticks = niceTicks(0, 1e6, 1e6);
        assert.strictEqual(ticks.length, 1000);
        assert.strictEqual(ticks[0], 0);
        assert.strictEqual(ticks[999], 999);
    });

    test('falls back to the start when no aligned tick fits', () => {
        assert.deepStrictEqual(niceTicks(0.001, 0.007, 1), [0.001]);
    });

    test('keeps ticks within the requested range for arbitrary ranges', () => {
        const ranges: Array<[number, number]> = [
            [0.1, 0.9],
            [-7.5, 3.2],
            [550e-9, 1150e-9],
            [1234.5, 9876.5]
        ];
        for (const [start, end] of ranges) {
            const ticks = niceTicks(start, end, 6);
            assert.ok(ticks.length > 0);
            for (const tick of ticks) {
                assert.ok(tick >= start - 1e-12, `tick ${tick} below ${start}`);
                assert.ok(tick <= end + 1e-12, `tick ${tick} above ${end}`);
            }
        }
    });
});
