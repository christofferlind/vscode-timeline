import type { TimelineData, TimeRange } from '../shared/timelineTypes.js';
import { itemOverlapsRange, mapTimeToX, normalizeRange } from '../shared/rangeMath.js';
import { getOverviewGeometry } from './geometry.js';
import { colorForLane, readTheme, withAlpha } from './theme.js';
import type { TimelineTheme } from './theme.js';

export interface OverviewRenderInput {
    canvas: HTMLCanvasElement;
    data: TimelineData;
    domain: TimeRange;
    viewport: TimeRange;
    range: TimeRange | null;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
    const safeRadius = Math.max(0, Math.min(radius, width / 2, height / 2));
    ctx.beginPath();
    ctx.moveTo(x + safeRadius, y);
    ctx.lineTo(x + width - safeRadius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + safeRadius);
    ctx.lineTo(x + width, y + height - safeRadius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - safeRadius, y + height);
    ctx.lineTo(x + safeRadius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - safeRadius);
    ctx.lineTo(x, y + safeRadius);
    ctx.quadraticCurveTo(x, y, x + safeRadius, y);
    ctx.closePath();
}

function collectLanes(data: TimelineData): string[] {
    return [...new Set(data.items.map((item) => item.lane))];
}

function resolveItemColor(itemColor: string | undefined, lane: string): string {
    if (typeof itemColor === 'string' && itemColor.trim().length > 0) {
        return itemColor;
    }
    return colorForLane(lane);
}

function drawItemBars(
    ctx: CanvasRenderingContext2D,
    theme: TimelineTheme,
    input: OverviewRenderInput,
    height: number,
    x0: number,
    x1: number
): void {
    const { data, domain, range } = input;
    const lanes = collectLanes(data);
    const laneIndex = new Map<string, number>();
    for (let index = 0; index < lanes.length; index += 1) {
        laneIndex.set(lanes[index], index);
    }
    const laneHeight = (height - 8) / lanes.length;
    const barHeight = Math.max(3, Math.min(10, laneHeight * 0.5));

    for (const item of data.items) {
        const index = laneIndex.get(item.lane);
        if (index === undefined) {
            continue;
        }
        const normalized = normalizeRange(item.start, item.end);
        const sx = mapTimeToX(normalized.start, domain, x0, x1);
        const ex = mapTimeToX(normalized.end, domain, x0, x1);
        let drawX: number;
        let drawWidth: number;
        if (ex - sx < 2) {
            drawX = clamp((sx + ex) / 2, x0, x1) - 1;
            drawWidth = 2;
        } else {
            drawX = Math.max(x0, sx);
            drawWidth = Math.min(x1, ex) - drawX;
        }
        if (drawWidth <= 0) {
            continue;
        }
        const barY = 4 + index * laneHeight + (laneHeight - barHeight) / 2;
        const inRange = range ? itemOverlapsRange(item, range) : true;
        ctx.globalAlpha = range && !inRange ? 0.35 : 1;
        roundRectPath(ctx, drawX, barY, drawWidth, barHeight, Math.min(2, drawWidth / 2, barHeight / 2));
        ctx.fillStyle = resolveItemColor(item.color, item.lane);
        ctx.fill();
        if (range && inRange) {
            ctx.strokeStyle = theme.accent;
            ctx.lineWidth = 1;
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
    }
}

function drawOverlays(ctx: CanvasRenderingContext2D, theme: TimelineTheme, input: OverviewRenderInput, width: number, height: number, x0: number, x1: number): void {
    const vx0 = clamp(mapTimeToX(input.viewport.start, input.domain, x0, x1), 0, width);
    const vx1 = clamp(mapTimeToX(input.viewport.end, input.domain, x0, x1), 0, width);
    ctx.fillStyle = theme.light ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.45)';
    if (vx0 > 0) {
        ctx.fillRect(0, 0, vx0, height);
    }
    if (width - vx1 > 0) {
        ctx.fillRect(vx1, 0, width - vx1, height);
    }
    ctx.strokeStyle = withAlpha(theme.foreground, 0.55);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(vx0 + 0.5, 0.5, Math.max(0, vx1 - vx0 - 1), height - 1);
    ctx.setLineDash([]);

    if (input.range === null) {
        return;
    }
    const normalized = normalizeRange(input.range.start, input.range.end);
    const sx = clamp(mapTimeToX(normalized.start, input.domain, x0, x1), x0, x1);
    const ex = clamp(mapTimeToX(normalized.end, input.domain, x0, x1), x0, x1);
    const left = Math.min(sx, ex);
    const right = Math.max(sx, ex);
    if (right > left) {
        ctx.fillStyle = withAlpha(theme.accent, theme.light ? 0.16 : 0.2);
        ctx.fillRect(left, 0, right - left, height);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(left, 0.75, right - left, height - 1.5);
    }
    const handleWidth = 5;
    const handleHeight = Math.min(22, Math.max(8, height * 0.35));
    const handleY = (height - handleHeight) / 2;
    for (const edgeX of [left, right]) {
        if (edgeX < 0 || edgeX > width) {
            continue;
        }
        roundRectPath(ctx, edgeX - handleWidth / 2, handleY, handleWidth, handleHeight, 2);
        ctx.fillStyle = theme.accent;
        ctx.fill();
        ctx.strokeStyle = withAlpha('#000000', 0.25);
        ctx.lineWidth = 1;
        ctx.stroke();
    }
}

export function renderOverviewCanvas(input: OverviewRenderInput): void {
    const width = input.canvas.clientWidth;
    const height = input.canvas.clientHeight;
    if (width <= 0 || height <= 0) {
        return;
    }
    const dpr = window.devicePixelRatio || 1;
    input.canvas.width = Math.max(1, Math.round(width * dpr));
    input.canvas.height = Math.max(1, Math.round(height * dpr));
    const ctx = input.canvas.getContext('2d');
    if (!ctx) {
        return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const theme = readTheme();
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, width, height);
    if (input.data.items.length === 0) {
        return;
    }
    const geometry = getOverviewGeometry(width, height);
    const x0 = geometry.trackX0;
    const x1 = Math.max(x0 + 1, geometry.trackX1);
    drawItemBars(ctx, theme, input, height, x0, x1);
    drawOverlays(ctx, theme, input, width, height, x0, x1);
}
