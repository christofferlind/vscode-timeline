import * as vscode from 'vscode';
import type { TimelineController } from '../timeline/timelineController.js';
import { createTimelineApiCore } from './timelineApiCore.js';
import type { TimelineApiHandle } from './timelineApiCore.js';

export type {
    TimelineApi,
    TimelineSelectionEvent,
    TimelineDataProviderContext,
    ContributedTimelineItem,
    ContributedTimelineData,
    TimelineDataProvider,
    ShowResourcesOptions,
    ShowResourcesResult
} from './apiTypes.js';

export type {
    TimeRange,
    TimelineData,
    TimelineItem,
    TimelineSourceKind,
    TimelineDataProviderInfo
} from '../shared/timelineTypes.js';

export type { RangeChangeSource } from '../shared/protocol.js';

export type { TimelineApiHandle };

export interface CreateTimelineApiOptions {
    controller: TimelineController;
    reveal: () => Thenable<void>;
    log?: (message: string) => void;
}

function resolveSafeLogger(options: CreateTimelineApiOptions): (message: string) => void {
    let log: unknown;
    try {
        log = options.log;
    } catch {
        return () => {};
    }
    if (typeof log !== 'function') {
        return () => {};
    }
    const writer = log as (message: string) => void;
    return (message: string): void => {
        try {
            writer(message);
        } catch {
            return;
        }
    };
}

export function createTimelineApi(options: CreateTimelineApiOptions): TimelineApiHandle {
    const safeLog = resolveSafeLogger(options);
    return createTimelineApiCore({
        controller: options.controller,
        createCancellationSource: () => new vscode.CancellationTokenSource(),
        reveal: options.reveal,
        log: safeLog
    });
}
