export const MAIN_PLOT_PADDING_X = 12;
export const OVERVIEW_PLOT_PADDING_X = 8;
export const MAIN_AXIS_HEIGHT = 28;
export const OVERVIEW_HEIGHT = 64;

export interface CanvasGeometry {
    width: number;
    height: number;
    trackX0: number;
    trackX1: number;
}

export function getMainGeometry(cssWidth: number, cssHeight: number): CanvasGeometry {
    const trackX0 = MAIN_PLOT_PADDING_X;
    return {
        width: cssWidth,
        height: cssHeight,
        trackX0,
        trackX1: Math.max(trackX0, cssWidth - MAIN_PLOT_PADDING_X)
    };
}

export function getOverviewGeometry(cssWidth: number, cssHeight: number): CanvasGeometry {
    const trackX0 = OVERVIEW_PLOT_PADDING_X;
    return {
        width: cssWidth,
        height: cssHeight,
        trackX0,
        trackX1: Math.max(trackX0, cssWidth - OVERVIEW_PLOT_PADDING_X)
    };
}

export function clampX(x: number, geometry: CanvasGeometry): number {
    return Math.min(geometry.trackX1, Math.max(geometry.trackX0, x));
}
