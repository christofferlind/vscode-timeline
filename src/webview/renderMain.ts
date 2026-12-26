import type { TimelineData, TimeRange } from '../shared/timelineTypes.js';
import { formatTime, niceTicks } from '../shared/timeMath.js';
import { itemOverlapsRange, mapTimeToX, normalizeRange } from '../shared/rangeMath.js';
import { getMainGeometry, MAIN_AXIS_HEIGHT } from './geometry.js';
import { colorForLane, pickLabelColor, readTheme, withAlpha } from './theme.js';
import type { TimelineTheme } from './theme.js';

export interface MainRenderInput {
    canvas: HTMLCanvasElement;
    data: TimelineData;
    domain: TimeRange;
    viewport: TimeRange;
    range: TimeRange | null;
}

interface LaneLayout {
    top: number;
    headerHeight: number;
    itemHeight: number;
    itemY: number;
}

function roundRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number
): void {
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

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (maxWidth < 6) {
        return '';
    }
    if (ctx.measureText(text).width <= maxWidth) {
        return text;
    }

    let end = text.length;
    while (end > 0) {
        const candidate = `${text.slice(0, end)}…`;
        if (ctx.measureText(candidate).width <= maxWidth) {
            return candidate;
        }
        end -= 1;
    }

    return '';
}

function collectLanes(data: TimelineData): string[] {
    const lanes: string[] = [];
    const seen = new Set<string>();
    for (const item of data.items) {
        if (seen.has(item.lane)) {
            continue;
        }
        seen.add(item.lane);
        lanes.push(item.lane);
    }

    return lanes;
}

function resolveItemColor(itemColor: string | undefined, lane: string): string {
    if (typeof itemColor === 'string' && itemColor.trim().length > 0) {
        return itemColor;
    }

    return colorForLane(lane);
}

function drawEmptyState(
    ctx: CanvasRenderingContext2D,
    theme: TimelineTheme,
    width: number,
    height: number
): void {
    ctx.font = '12px sans-serif';
    ctx.fillStyle = theme.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('No timeline data', width / 2, height / 2);
}

function drawTicks(
    ctx: CanvasRenderingContext2D,
    theme: TimelineTheme,
    viewport: TimeRange,
    width: number,
    x0: number,
    x1: number,
    axisY: number
): void {
    const targetCount = Math.max(2, Math.floor((width - 24) / 110));
    const ticks = niceTicks(viewport.start, viewport.end, targetCount);

    ctx.save();
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    for (const tick of ticks) {
        const x = mapTimeToX(tick, viewport, x0, x1);
        if (x < x0 || x > x1) {
            continue;
        }
        ctx.moveTo(x, 0);
        ctx.lineTo(x, axisY);
    }
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, axisY);
    ctx.lineTo(x1, axisY);
    ctx.stroke();

    ctx.font = '11px sans-serif';
    ctx.fillStyle = theme.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let previousRight = -Infinity;
    for (const tick of ticks) {
        const x = mapTimeToX(tick, viewport, x0, x1);
        if (x < x0 || x > x1) {
            continue;
        }
        ctx.strokeStyle = theme.border;
        ctx.beginPath();
        ctx.moveTo(x, axisY);
        ctx.lineTo(x, axisY + 4);
        ctx.stroke();

        const label = formatTime(tick);
        const halfWidth = ctx.measureText(label).width / 2;
        const minCenter = 4 + halfWidth;
        const maxCenter = width - 4 - halfWidth;
        if (minCenter > maxCenter) {
            continue;
        }
        const center = Math.min(maxCenter, Math.max(minCenter, x));
        const left = center - halfWidth;
        const right = center + halfWidth;
        if (left < previousRight + 8) {
            continue;
        }
        ctx.fillText(label, center, axisY + 6);
        previousRight = right;
    }
    ctx.restore();
}

function buildLaneLayouts(
    ctx: CanvasRenderingContext2D,
    theme: TimelineTheme,
    lanes: readonly string[],
    laneAreaHeight: number,
    x0: number,
    x1: number
): LaneLayout[] {
    const laneHeight = laneAreaHeight / lanes.length;
    const layouts: LaneLayout[] = [];

    for (let index = 0; index < lanes.length; index += 1) {
        const laneTop = index * laneHeight;
        const laneBottom = laneTop + laneHeight;
        const headerHeight = Math.min(22, Math.max(12, laneHeight * 0.3));
        const itemAreaTop = laneTop + headerHeight + 2;
        const itemAreaBottom = laneBottom - 2;
        const itemAreaHeight = Math.max(0, itemAreaBottom - itemAreaTop);
        const itemHeight = laneHeight < 24
            ? Math.max(6, Math.min(34, laneHeight - 4))
            : Math.max(10, Math.min(34, itemAreaHeight - 6));
        const itemY = (itemAreaTop + itemAreaBottom) / 2 - itemHeight / 2;

        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const labelY = laneTop + headerHeight / 2;
        ctx.fillStyle = colorForLane(lanes[index]);
        ctx.fillRect(x0, labelY - 3, 6, 6);
        ctx.fillStyle = theme.foreground;
        ctx.fillText(lanes[index], x0 + 10, labelY);

        ctx.strokeStyle = theme.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x0, laneTop + headerHeight);
        ctx.lineTo(x1, laneTop + headerHeight);
        ctx.stroke();

        layouts.push({ top: laneTop, headerHeight, itemHeight, itemY });
    }

    return layouts;
}

function drawHandle(
    ctx: CanvasRenderingContext2D,
    theme: TimelineTheme,
    edgeX: number,
    x0: number,
    x1: number,
    laneAreaHeight: number
): void {
    if (edgeX < x0 || edgeX > x1) {
        return;
    }
    const handleWidth = 6;
    const handleHeight = Math.min(28, Math.max(10, laneAreaHeight * 0.3));
    const handleX = edgeX - handleWidth / 2;
    const handleY = (laneAreaHeight - handleHeight) / 2;
    roundRectPath(ctx, handleX, handleY, handleWidth, handleHeight, 3);
    ctx.fillStyle = theme.accent;
    ctx.fill();
    ctx.strokeStyle = withAlpha('#000000', 0.25);
    ctx.lineWidth = 1;
    ctx.stroke();
}

function drawSelectionOverlay(
    ctx: CanvasRenderingContext2D,
    theme: TimelineTheme,
    range: TimeRange,
    viewport: TimeRange,
    x0: number,
    x1: number,
    laneAreaHeight: number
): void {
    const selected = normalizeRange(range.start, range.end);
    const startX = mapTimeToX(selected.start, viewport, x0, x1);
    const endX = mapTimeToX(selected.end, viewport, x0, x1);
    const left = Math.max(x0, Math.min(startX, endX));
    const right = Math.min(x1, Math.max(startX, endX));

    if (right > left) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x0, 0, x1 - x0, laneAreaHeight);
        ctx.clip();
        ctx.fillStyle = withAlpha(theme.accent, theme.light ? 0.1 : 0.12);
        ctx.fillRect(left, 0, right - left, laneAreaHeight);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(left, 0, right - left, laneAreaHeight);
        ctx.restore();
    }

    drawHandle(ctx, theme, startX, x0, x1, laneAreaHeight);
    drawHandle(ctx, theme, endX, x0, x1, laneAreaHeight);
}

export function renderMainCanvas(input: MainRenderInput): void {
    const { canvas, data, viewport, range } = input;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width <= 0 || height <= 0) {
        return;
    }

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const theme = readTheme();
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, width, height);

    const geometry = getMainGeometry(width, height);
    const x0 = geometry.trackX0;
    const x1 = Math.max(x0 + 1, geometry.trackX1);
    const laneAreaHeight = Math.max(0, height - MAIN_AXIS_HEIGHT);

    if (data.items.length === 0 || laneAreaHeight < 10) {
        drawEmptyState(ctx, theme, width, height);
        return;
    }

    drawTicks(ctx, theme, viewport, width, x0, x1, laneAreaHeight);

    const lanes = collectLanes(data);
    const laneIndex = new Map<string, number>();
    for (let index = 0; index < lanes.length; index += 1) {
        laneIndex.set(lanes[index], index);
    }
    const layouts = buildLaneLayouts(ctx, theme, lanes, laneAreaHeight, x0, x1);
    const active = range !== null;

    for (const item of data.items) {
        const index = laneIndex.get(item.lane);
        if (index === undefined) {
            continue;
        }
        const layout = layouts[index];
        const normalized = normalizeRange(item.start, item.end);
        const sx = mapTimeToX(normalized.start, viewport, x0, x1);
        const ex = mapTimeToX(normalized.end, viewport, x0, x1);
        if (ex < x0 || sx > x1) {
            continue;
        }

        const rawWidth = ex - sx;
        let drawX: number;
        let drawW: number;
        if (rawWidth < 4) {
            const centerX = Math.min(x1, Math.max(x0, (sx + ex) / 2));
            drawX = centerX - 2;
            drawW = 4;
        } else {
            const visibleStart = Math.max(x0, sx);
            const visibleEnd = Math.min(x1, ex);
            if (visibleEnd <= visibleStart) {
                continue;
            }
            drawX = visibleStart;
            drawW = visibleEnd - visibleStart;
        }

        const fillColor = resolveItemColor(item.color, item.lane);
        const inRange = range ? itemOverlapsRange(item, range) : true;
        const itemHeight = layout.itemHeight;
        const itemY = layout.itemY;

        ctx.save();
        ctx.globalAlpha = active && !inRange ? 0.28 : 1;
        roundRectPath(ctx, drawX, itemY, drawW, itemHeight, Math.min(4, drawW / 2, itemHeight / 2));
        ctx.fillStyle = fillColor;
        ctx.fill();
        if (active && inRange) {
            ctx.strokeStyle = theme.accent;
            ctx.lineWidth = 1.5;
        } else {
            ctx.strokeStyle = withAlpha(theme.light ? '#000000' : '#ffffff', 0.18);
            ctx.lineWidth = 1;
        }
        ctx.stroke();

        if (drawW >= 18 && itemHeight >= 12 && item.label.length > 0) {
            ctx.font = `${itemHeight >= 24 ? 12 : 11}px sans-serif`;
            ctx.fillStyle = pickLabelColor(fillColor);
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const fitted = fitText(ctx, item.label, drawW - 8);
            if (fitted.length > 0) {
                ctx.fillText(fitted, drawX + drawW / 2, itemY + itemHeight / 2);
            }
        }
        ctx.restore();
    }

    if (range !== null) {
        drawSelectionOverlay(ctx, theme, range, viewport, x0, x1, laneAreaHeight);
    }
}
