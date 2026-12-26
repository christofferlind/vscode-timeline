import type { TimeRange, TimelineData } from '../shared/timelineTypes.js';
import type {
    HostToWebviewMessage,
    RangeChangeSource,
    TestPointerMessage,
    WebviewLogMessage,
    WebviewTestState,
    WebviewToHostMessage
} from '../shared/protocol.js';
import { isHostToWebviewMessage } from '../shared/protocol.js';
import {
    clampRangeToDomain,
    clampViewport,
    fitDomain,
    getDataDomain,
    itemsInRange,
    rangesEqual,
    zoomToRange,
    zoomViewport
} from '../shared/rangeMath.js';
import { buildTimelineWebviewContext } from '../shared/webviewContext.js';
import { getMainGeometry, getOverviewGeometry } from './geometry.js';
import { attachCanvasInteractions } from './interactions.js';
import { renderMainCanvas } from './renderMain.js';
import { renderOverviewCanvas } from './renderOverview.js';
import { renderPointsList } from './pointsList.js';

interface VsCodeApi {
    postMessage(message: unknown): void;
    getState(): unknown;
    setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();

const sourceLabels: Record<string, string> = {
    sample: 'Sample trace',
    selection: 'Editor selection',
    api: 'Extension API',
    empty: 'No data'
};

let data: TimelineData = {
    id: '',
    title: 'Timeline',
    items: [],
    sourceKind: 'empty'
};
let range: TimeRange | null = null;
let domain: TimeRange = getDataDomain(data);
let viewport: TimeRange = fitDomain(domain);
let notice: string | null = null;

let appElement: HTMLElement;
let titleElement: HTMLElement;
let sourceElement: HTMLElement;
let noticeElement: HTMLElement;
let timelineCanvas: HTMLCanvasElement;
let overviewCanvas: HTMLCanvasElement;
let pointsHeader: HTMLElement;
let pointsList: HTMLElement;
let zoomSelectionButton: HTMLButtonElement;
let zoomInButton: HTMLButtonElement;
let zoomOutButton: HTMLButtonElement;
let zoomFitButton: HTMLButtonElement;
let clearSelectionButton: HTMLButtonElement;

function postMessage(message: WebviewToHostMessage): void {
    vscode.postMessage(message);
}

function reportError(context: string, error: unknown): void {
    let message: string;
    if (error instanceof Error) {
        message = `${context}: ${error.message}${error.stack ? `\n${error.stack}` : ''}`;
    } else {
        message = `${context}: ${String(error)}`;
    }

    if (message.length > 2000) {
        message = message.slice(0, 2000);
    }

    const logMessage: WebviewLogMessage = {
        type: 'webviewLog',
        level: 'error',
        message
    };
    postMessage(logMessage);
}

function getElement<T extends HTMLElement>(id: string): T {
    const element = document.getElementById(id);
    if (!element) {
        throw new Error(`Missing required element #${id}`);
    }

    return element as T;
}

function sourceLabel(timelineData: TimelineData): string {
    return sourceLabels[timelineData.sourceKind] ?? 'Timeline';
}

function render(): void {
    domain = getDataDomain(data);
    viewport = clampViewport(viewport, domain);
    if (range !== null) {
        range = clampRangeToDomain(range, domain);
    }

    titleElement.textContent = data.title || 'Timeline';
    sourceElement.textContent = sourceLabel(data);
    noticeElement.hidden = notice === null;
    noticeElement.textContent = notice ?? '';
    appElement.dataset.vscodeContext = JSON.stringify(
        buildTimelineWebviewContext(range, viewport, domain)
    );

    const hasSelection = range !== null;
    zoomSelectionButton.disabled = !hasSelection;
    clearSelectionButton.disabled = !hasSelection;

    renderMainCanvas({
        canvas: timelineCanvas,
        data,
        domain,
        viewport,
        range
    });
    renderOverviewCanvas({
        canvas: overviewCanvas,
        data,
        domain,
        viewport,
        range
    });
    renderPointsList(
        {
            header: pointsHeader,
            list: pointsList
        },
        data,
        {
            range,
            viewport,
            domain
        },
        (id) => {
            postMessage({ type: 'itemActivated', id });
        }
    );
}

function applyUserViewport(nextViewport: TimeRange): void {
    domain = getDataDomain(data);
    const clamped = clampViewport(nextViewport, domain);
    if (rangesEqual(viewport, clamped)) {
        return;
    }

    viewport = clamped;
    render();
    postMessage({ type: 'viewportChanged', viewport });
}

function zoomViewportToRange(targetRange: TimeRange): void {
    domain = getDataDomain(data);
    const nextViewport = zoomToRange(viewport, targetRange, domain);
    if (rangesEqual(viewport, nextViewport)) {
        return;
    }

    viewport = nextViewport;
    render();
    postMessage({ type: 'viewportChanged', viewport });
}

function zoomToSelection(): void {
    if (range === null) {
        return;
    }

    zoomViewportToRange(range);
}

function resetZoom(): void {
    domain = getDataDomain(data);
    const nextViewport = fitDomain(domain);
    if (rangesEqual(viewport, nextViewport)) {
        return;
    }

    viewport = nextViewport;
    render();
    postMessage({ type: 'viewportChanged', viewport });
}

function zoomBy(factor: number): void {
    const midpoint = viewport.start + (viewport.end - viewport.start) / 2;
    const nextViewport = zoomViewport(viewport, factor, midpoint, domain);
    applyUserViewport(nextViewport);
}

function liveRange(nextRange: TimeRange | null, nextViewport?: TimeRange): void {
    const currentDomain = getDataDomain(data);
    range = nextRange === null ? null : clampRangeToDomain(nextRange, currentDomain);
    let viewportChanged = false;
    if (nextViewport !== undefined) {
        const clampedViewport = clampViewport(nextViewport, currentDomain);
        if (!rangesEqual(viewport, clampedViewport)) {
            viewport = clampedViewport;
            viewportChanged = true;
        }
    }
    render();
    if (viewportChanged) {
        postMessage({ type: 'viewportChanged', viewport });
    }
}

function commitRange(nextRange: TimeRange | null, source: RangeChangeSource): void {
    const currentDomain = getDataDomain(data);
    range = nextRange === null ? null : clampRangeToDomain(nextRange, currentDomain);
    render();
    postMessage({ type: 'rangeChanged', range, source });
}

function clearSelection(): void {
    if (range === null) {
        return;
    }

    range = null;
    render();
    postMessage({ type: 'rangeChanged', range: null, source: 'clear' });
}

function handleTestPointer(message: TestPointerMessage): void {
    const canvas = message.target === 'overview' ? overviewCanvas : timelineCanvas;
    try {
        const rect = canvas.getBoundingClientRect();
        for (const event of message.events) {
            const clientX = rect.left + event.x;
            const clientY = rect.top + (event.y ?? rect.height / 2);
            if (event.type === 'dblclick') {
                canvas.dispatchEvent(new MouseEvent('dblclick', {
                    clientX,
                    clientY,
                    bubbles: true,
                    cancelable: true
                }));
                continue;
            }
            if (event.type === 'wheel') {
                canvas.dispatchEvent(new WheelEvent('wheel', {
                    clientX,
                    clientY,
                    deltaY: event.deltaY ?? 0,
                    shiftKey: event.shiftKey ?? false,
                    bubbles: true,
                    cancelable: true
                }));
                continue;
            }

            canvas.dispatchEvent(new PointerEvent(event.type, {
                clientX,
                clientY,
                button: event.button ?? 0,
                buttons: event.type === 'pointerup' ? 0 : 1,
                pointerId: event.pointerId ?? 1,
                pointerType: 'mouse',
                isPrimary: true,
                bubbles: true,
                cancelable: true
            }));
        }
        postMessage({ type: 'testPointerResult', requestId: message.requestId, ok: true });
    } catch (error) {
        postMessage({
            type: 'testPointerResult',
            requestId: message.requestId,
            ok: false,
            error: error instanceof Error ? error.message : String(error)
        });
    }
}

function handleHostMessage(message: HostToWebviewMessage): void {
    switch (message.type) {
        case 'hydrate': {
            const snapshot = message.snapshot;
            data = snapshot.data;
            domain = getDataDomain(data);
            range = snapshot.range === null ? null : clampRangeToDomain(snapshot.range, domain);
            viewport = snapshot.viewport === null
                ? fitDomain(domain)
                : clampViewport(snapshot.viewport, domain);
            notice = snapshot.notice;
            render();
            break;
        }
        case 'setData': {
            data = message.data;
            domain = getDataDomain(data);
            range = message.range === null ? null : clampRangeToDomain(message.range, domain);
            viewport = fitDomain(domain);
            notice = message.notice;
            render();
            break;
        }
        case 'setRange': {
            const currentDomain = getDataDomain(data);
            range = message.range === null ? null : clampRangeToDomain(message.range, currentDomain);
            render();
            break;
        }
        case 'setViewport': {
            domain = getDataDomain(data);
            viewport = message.viewport === null
                ? fitDomain(domain)
                : clampViewport(message.viewport, domain);
            render();
            break;
        }
        case 'setNotice': {
            notice = message.notice;
            render();
            break;
        }
        case 'zoomToSelection': {
            zoomToSelection();
            break;
        }
        case 'resetZoom': {
            resetZoom();
            break;
        }
        case 'zoomIn': {
            zoomBy(0.8);
            break;
        }
        case 'zoomOut': {
            zoomBy(1.25);
            break;
        }
        case 'testRequestState': {
            const context = buildTimelineWebviewContext(range, viewport, domain);
            const state: WebviewTestState = {
                dataId: data.id,
                range,
                viewport,
                itemsInRange: range === null ? [] : itemsInRange(data.items, range).map((item) => item.id),
                notice,
                context: {
                    webviewSection: context.webviewSection,
                    timelineHasSelection: context.timelineHasSelection,
                    timelineZoomed: context.timelineZoomed
                },
                canvasSizes: {
                    main: {
                        width: timelineCanvas.clientWidth,
                        height: timelineCanvas.clientHeight
                    },
                    overview: {
                        width: overviewCanvas.clientWidth,
                        height: overviewCanvas.clientHeight
                    }
                }
            };
            postMessage({ type: 'testState', requestId: message.requestId, state });
            break;
        }
        case 'testPointer': {
            handleTestPointer(message);
            break;
        }
        default:
            break;
    }
}

function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
        return false;
    }

    return (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
    );
}

function isButtonTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
        return false;
    }

    return target.tagName === 'BUTTON' || target.tagName === 'A';
}

function handleKeydown(event: KeyboardEvent): void {
    if (isEditableTarget(event.target)) {
        return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
    }

    switch (event.key) {
        case 'Escape': {
            if (range !== null) {
                clearSelection();
                event.preventDefault();
            }
            break;
        }
        case 'Enter': {
            if (!isButtonTarget(event.target) && range !== null) {
                zoomToSelection();
                event.preventDefault();
            }
            break;
        }
        case '+':
        case '=': {
            zoomBy(0.8);
            event.preventDefault();
            break;
        }
        case '-':
        case '_': {
            zoomBy(1.25);
            event.preventDefault();
            break;
        }
        case '0': {
            resetZoom();
            event.preventDefault();
            break;
        }
        default:
            break;
    }
}

function boot(): void {
    appElement = getElement('app');
    titleElement = getElement('data-title');
    sourceElement = getElement('data-source');
    noticeElement = getElement('notice');
    timelineCanvas = getElement<HTMLCanvasElement>('timeline-canvas');
    overviewCanvas = getElement<HTMLCanvasElement>('overview-canvas');
    pointsHeader = getElement('points-header');
    pointsList = getElement('points-list');
    zoomSelectionButton = getElement<HTMLButtonElement>('zoom-selection');
    zoomInButton = getElement<HTMLButtonElement>('zoom-in');
    zoomOutButton = getElement<HTMLButtonElement>('zoom-out');
    zoomFitButton = getElement<HTMLButtonElement>('zoom-fit');
    clearSelectionButton = getElement<HTMLButtonElement>('clear-selection');

    zoomSelectionButton.addEventListener('click', () => {
        zoomToSelection();
    });
    zoomInButton.addEventListener('click', () => {
        zoomBy(0.8);
    });
    zoomOutButton.addEventListener('click', () => {
        zoomBy(1.25);
    });
    zoomFitButton.addEventListener('click', () => {
        resetZoom();
    });
    clearSelectionButton.addEventListener('click', () => {
        clearSelection();
    });

    attachCanvasInteractions({
        canvas: timelineCanvas,
        getGeometry: getMainGeometry,
        getMappingViewport: () => viewport,
        getViewport: () => viewport,
        getRange: () => range,
        getDomain: () => domain,
        liveRange,
        commitRange,
        zoomToRange: zoomViewportToRange,
        followRangeViewport: false,
        onWheelViewport: applyUserViewport,
        enableWheelZoom: true
    });
    attachCanvasInteractions({
        canvas: overviewCanvas,
        getGeometry: getOverviewGeometry,
        getMappingViewport: () => domain,
        getViewport: () => viewport,
        getRange: () => range,
        getDomain: () => domain,
        liveRange,
        commitRange,
        zoomToRange: zoomViewportToRange,
        followRangeViewport: true,
        onWheelViewport: applyUserViewport,
        enableWheelZoom: false
    });

    window.addEventListener('keydown', handleKeydown);
    window.addEventListener('message', (event: MessageEvent<unknown>) => {
        const message = event.data;
        if (!isHostToWebviewMessage(message)) {
            return;
        }

        try {
            handleHostMessage(message);
        } catch (error) {
            reportError('Failed to handle host message', error);
        }
    });

    const resizeObserver = new ResizeObserver(() => {
        render();
    });
    resizeObserver.observe(timelineCanvas);
    resizeObserver.observe(overviewCanvas);

    const themeObserver = new MutationObserver(() => {
        render();
    });
    themeObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['class']
    });

    render();
    postMessage({ type: 'ready' });
}

window.addEventListener('error', (event) => {
    reportError('Uncaught webview error', event.error ?? event.message);
});

window.addEventListener('unhandledrejection', (event) => {
    reportError('Unhandled webview rejection', event.reason);
});

try {
    boot();
} catch (error) {
    reportError('Failed to initialize timeline webview', error);
}
