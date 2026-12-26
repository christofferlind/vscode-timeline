export interface TimelineTheme {
    background: string;
    foreground: string;
    muted: string;
    grid: string;
    border: string;
    accent: string;
    light: boolean;
}

export const LANE_PALETTE: readonly string[] = [
    '#4f5fd6',
    '#3fa85f',
    '#9aa0a6',
    '#d64545',
    '#c9a227',
    '#3aa6b9',
    '#b06fd6',
    '#d97706'
];

interface RgbColor {
    r: number;
    g: number;
    b: number;
}

const HEX_PATTERN = /^[0-9a-f]+$/i;
const RGB_FUNCTION_PATTERN =
    /^rgba?\(\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:\s*,\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+))?\s*\)$/i;

function readCssVariable(style: CSSStyleDeclaration, name: string, fallback: string): string {
    const value = style.getPropertyValue(name).trim();
    if (value.length === 0) {
        return fallback;
    }

    return value;
}

function clampChannel(value: number): number {
    return Math.min(255, Math.max(0, Math.round(value)));
}

function clampAlpha(alpha: number): number {
    if (!Number.isFinite(alpha)) {
        return 1;
    }

    return Math.min(1, Math.max(0, alpha));
}

function parseHexColor(color: string): RgbColor | null {
    const trimmed = color.trim();
    if (!trimmed.startsWith('#')) {
        return null;
    }

    const hex = trimmed.slice(1);
    if (!HEX_PATTERN.test(hex)) {
        return null;
    }

    if (hex.length === 3 || hex.length === 4) {
        return {
            r: parseInt(hex[0] + hex[0], 16),
            g: parseInt(hex[1] + hex[1], 16),
            b: parseInt(hex[2] + hex[2], 16)
        };
    }

    if (hex.length === 6 || hex.length === 8) {
        return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16)
        };
    }

    return null;
}

function parseFunctionColor(color: string): RgbColor | null {
    const match = RGB_FUNCTION_PATTERN.exec(color.trim());
    if (!match) {
        return null;
    }

    const red = Number(match[1]);
    const green = Number(match[2]);
    const blue = Number(match[3]);
    if (!Number.isFinite(red) || !Number.isFinite(green) || !Number.isFinite(blue)) {
        return null;
    }

    return {
        r: clampChannel(red),
        g: clampChannel(green),
        b: clampChannel(blue)
    };
}

function parseColor(color: string): RgbColor | null {
    return parseHexColor(color) ?? parseFunctionColor(color);
}

export function readTheme(): TimelineTheme {
    const style = getComputedStyle(document.body);
    const light = document.body.classList.contains('vscode-light');
    return {
        background: readCssVariable(style, '--vscode-editor-background', '#1e1e1e'),
        foreground: readCssVariable(style, '--vscode-foreground', '#cccccc'),
        muted: readCssVariable(
            style,
            '--vscode-descriptionForeground',
            light ? '#5f5f5f' : '#9d9d9d'
        ),
        grid: light ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.14)',
        border: readCssVariable(
            style,
            '--vscode-panel-border',
            light ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.16)'
        ),
        accent: readCssVariable(style, '--vscode-focusBorder', '#f5c542'),
        light
    };
}

export function colorForLane(lane: string): string {
    let hash = 0;
    for (let index = 0; index < lane.length; index += 1) {
        hash = (hash * 31 + lane.charCodeAt(index)) % 0x7fffffff;
    }

    return LANE_PALETTE[hash % LANE_PALETTE.length];
}

function parseCssColorWithCanvas(color: string): RgbColor | null {
    try {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (context === null) {
            return null;
        }
        context.fillStyle = '#000000';
        context.fillStyle = color;
        const normalized = context.fillStyle;
        if (typeof normalized !== 'string') {
            return null;
        }

        return parseHexColor(normalized) ?? parseFunctionColor(normalized);
    } catch {
        return null;
    }
}

export function pickLabelColor(fillColor: string): string {
    const rgb = parseColor(fillColor) ?? parseCssColorWithCanvas(fillColor) ?? { r: 255, g: 255, b: 255 };
    const luminance = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
    if (luminance > 150) {
        return '#111111';
    }

    return '#ffffff';
}

export function withAlpha(color: string, alpha: number): string {
    const clampedAlpha = clampAlpha(alpha);
    const rgb = parseColor(color);
    if (!rgb) {
        return `rgba(128, 128, 128, ${clampedAlpha})`;
    }

    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clampedAlpha})`;
}
