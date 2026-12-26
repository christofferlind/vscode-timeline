export type TimeUnit = 'ns' | 'µs' | 'ms' | 's';

export const UNIT_SECONDS: Readonly<Record<TimeUnit, number>> = {
    ns: 1e-9,
    'µs': 1e-6,
    ms: 1e-3,
    s: 1
};

const UNIT_ALIASES: Readonly<Record<string, TimeUnit>> = {
    ns: 'ns',
    us: 'µs',
    'µs': 'µs',
    'μs': 'µs',
    ms: 'ms',
    s: 's'
};

const TIME_TOKEN_PATTERN = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(ns|us|µs|μs|ms|s)?\s*$/i;

export interface ParsedTime {
    value: number;
    unit: TimeUnit;
}

export function parseTimeToken(text: string, defaultUnit?: TimeUnit): ParsedTime | null {
    const match = TIME_TOKEN_PATTERN.exec(text);
    if (!match) {
        return null;
    }

    const rawUnit = match[2]?.toLowerCase();
    const unit = rawUnit ? UNIT_ALIASES[rawUnit] : defaultUnit;
    if (!unit) {
        return null;
    }

    const value = Number(match[1]);
    if (!Number.isFinite(value)) {
        return null;
    }

    return { value, unit };
}

export function parseTimeString(text: string, defaultUnit?: TimeUnit): number | null {
    const parsed = parseTimeToken(text, defaultUnit);
    if (!parsed) {
        return null;
    }

    return parsed.value * UNIT_SECONDS[parsed.unit];
}

export function chooseTimeUnit(seconds: number): TimeUnit {
    const magnitude = Math.abs(seconds);
    if (magnitude < 1e-6) {
        return 'ns';
    }
    if (magnitude < 1e-3) {
        return 'µs';
    }
    if (magnitude < 1) {
        return 'ms';
    }

    return 's';
}

export function toUnit(seconds: number, unit: TimeUnit): number {
    return seconds / UNIT_SECONDS[unit];
}

export function formatTime(seconds: number, decimals = 1): string {
    if (!Number.isFinite(seconds)) {
        return '—';
    }

    const unit = chooseTimeUnit(seconds);
    const value = toUnit(seconds, unit);
    const safeDecimals = Math.max(0, Math.min(9, Math.floor(decimals)));
    return `${value.toFixed(safeDecimals)} ${unit}`;
}

export function formatTimeRange(start: number, end: number, decimals = 1): string {
    return `${formatTime(start, decimals)} – ${formatTime(end, decimals)}`;
}

export function niceTicks(start: number, end: number, targetCount = 6): number[] {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        return Number.isFinite(start) ? [start] : [];
    }

    const span = end - start;
    if (!Number.isFinite(span) || span <= 0) {
        return [start];
    }

    const safeTargetCount = Number.isFinite(targetCount) ? targetCount : 6;
    const count = Math.max(1, Math.floor(safeTargetCount));
    const rawStep = span / count;
    const exponent = Math.floor(Math.log10(rawStep));
    const magnitude = 10 ** exponent;
    if (!Number.isFinite(magnitude) || magnitude <= 0) {
        return [start];
    }

    const normalized = rawStep / magnitude;

    let multiplier = 10;
    if (normalized <= 1) {
        multiplier = 1;
    } else if (normalized <= 2) {
        multiplier = 2;
    } else if (normalized <= 5) {
        multiplier = 5;
    }

    const step = multiplier * magnitude;
    if (!Number.isFinite(step) || step <= 0) {
        return [start];
    }

    const epsilon = step * 1e-9;
    const first = Math.ceil((start - epsilon) / step) * step;
    const ticks: number[] = [];

    for (let index = 0; index < 1000; index += 1) {
        const value = first + index * step;
        if (!Number.isFinite(value)) {
            break;
        }
        if (value > end + epsilon) {
            break;
        }
        ticks.push(Math.abs(value) < epsilon ? 0 : value);
    }

    if (ticks.length === 0) {
        return [start];
    }

    return ticks;
}
