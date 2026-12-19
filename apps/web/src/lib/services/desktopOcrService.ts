import { randomBytes } from "node:crypto";

import {
    AuthorizationError,
    DESKTOP_KEY_PREFIX,
    domainSkipsStage,
    NotFoundError,
    SETTING_KEYS,
    findStage,
    joinNetworkPath,
    ocrRecipe,
    ocrSettingsOf,
    ocrSettingsRecordSchema,
    processingPauseSchema,
    holdsUntil,
    stagePolicySchema,
    stillFindings,
    sweepIncludes,
    type DesktopClaimInput,
    type DesktopClaimResult,
    type DesktopKey,
    type DesktopResult,
    type DesktopStatus,
    type OcrSettingsRecord,
    type ReconciledText,
    type StageDefinition,
} from "@private-stock/core";
import { lastActiveAt, loadConfig } from "@private-stock/core/server";
import {
    jobRepo,
    knownText,
    mediaRepo,
    mediaTextRepo,
    ocrTagMatchRepo,
    searchRepo,
    settingRepo,
    stageRepo,
} from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { hashDesktopKey } from "../auth/desktopAuth";
import { clearProcessingCache } from "./pipelineService";

/**
 * A second reading on the desktop (§5d): handing the helper its work and storing what it read.
 *
 * The helper runs `runReadPlan` itself, against the same settings, so a video arrives here already
 * reconciled and floored -- what the `ocr` job would have stored had its reader been the GPU one.
 * A photograph arrives as raw lines, because the still rules hold them up against what the library
 * knows, and only this side has the library.
 *
 * Storing is the `ocr` job's sequence with the reader changed: replace this reader's unreviewed
 * rows, ask for the search document again, rematch the performer and source pairs, record the
 * outcome.
 */

const READER = "desktop" as const;

const stage = (): StageDefinition => findStage("ocrDesktop")!;

/** The stored OCR record, or the defaults: the same fallback the `ocr` job reads with. */
const loadRecord = (): OcrSettingsRecord => {
    const parsed = ocrSettingsRecordSchema.safeParse(settingRepo.get(SETTING_KEYS.ocr, {}));

    return parsed.success ? parsed.data : ocrSettingsRecordSchema.parse({});
};

/**
 * Whether background work should stand aside, as the worker would decide it (§7c): processing
 * paused, or somebody using the library. The helper's load is on the NAS's disks, read over the
 * network, which is the very thing "out of the way while you are here" protects.
 */
const standingAside = (): boolean => {
    const pause = processingPauseSchema.safeParse(settingRepo.get(SETTING_KEYS.pause, {}));

    if (pause.success && pause.data.paused) {
        return true;
    }

    const runAnywayUntil = pause.success ? pause.data.runAnywayUntil : null;

    return holdsUntil(lastActiveAt(loadConfig()), runAnywayUntil, Date.now()) !== null;
};

export const claimDesktopWork = (input: DesktopClaimInput): DesktopClaimResult => {
    const settings = ocrSettingsOf(loadRecord());
    const policy = stagePolicySchema.safeParse(settingRepo.get(SETTING_KEYS.stagePolicy, {}));

    if (!sweepIncludes(stage(), policy.success ? policy.data : {})) {
        return { items: [], wait: "off", settings };
    }

    if (standingAside()) {
        return { items: [], wait: "busy", settings };
    }

    const definition = stage();

    /**
     * A room that does not read text (§21) is settled here, as the worker's runner settles it for
     * its own stages: the helper has no runner, so this is the one place that can. Asked again
     * until a batch has something to read, so a run of Parlour items cannot end the night early.
     */
    for (;;) {
        const work = stageRepo.desktopWork(definition, input.limit, input.exclude);
        const skipped = work.filter((item) => domainSkipsStage(item.domain, definition.name));

        for (const item of skipped) {
            stageRepo.record({
                mediaId: item.mediaId,
                stage: definition.name,
                version: definition.version,
                state: "skipped",
            });
        }

        if (skipped.length > 0) clearProcessingCache();

        const items = work
            .filter((item) => !domainSkipsStage(item.domain, definition.name))
            .map((item) => ({
                mediaId: item.mediaId,
                kind: item.kind,
                path: joinNetworkPath(item.networkPath, item.relPath),
                durationMs: item.durationMs,
            }));

        if (items.length > 0 || skipped.length === 0) {
            return { items, wait: items.length === 0 ? "done" : null, settings };
        }
    }
};

const stringsOf = (mediaId: string): string[] =>
    mediaTextRepo.listForMedia(mediaId, { includeDismissed: true }).map((row) => row.textNorm);

export const recordDesktopResult = (result: DesktopResult): void => {
    const media = mediaRepo.findBasic(result.mediaId);

    if (!media) {
        throw new NotFoundError("Media not found");
    }

    const definition = stage();

    if (result.outcome === "failed") {
        // Retried by the helper's next request, up to the stage's attempts, like any stage.
        stageRepo.record({
            mediaId: result.mediaId,
            stage: definition.name,
            version: definition.version,
            state: "failed",
            detail: result.detail,
        });
        clearProcessingCache();
        return;
    }

    const record = loadRecord();
    const hasTimeline = media.kind === "video";
    const worth: ReconciledText[] = hasTimeline
        ? (result.findings ?? [])
        : stillFindings(
              (result.observations ?? []).map((line) => ({ ...line, atMs: 0 })),
              knownText(),
              ocrSettingsOf(record)
          );
    const before = stringsOf(result.mediaId);

    mediaTextRepo.replaceMachineFindings(result.mediaId, worth, hasTimeline, READER);
    // Text is part of what an item matches on, so the document is now out of date.
    searchRepo.requestReindex([result.mediaId]);
    ocrTagMatchRepo.rematchStrings([...before, ...stringsOf(result.mediaId)]);
    // A name read here may tag by itself (§5d "A full name on screen").
    jobRepo.enqueueKind("screenNames", 210);

    stageRepo.record({
        mediaId: result.mediaId,
        stage: definition.name,
        version: definition.version,
        state: worth.length === 0 ? "empty" : "done",
        recipe: `${result.engine}/${ocrRecipe(record, media.kind)}`.slice(0, 100),
    });
    clearProcessingCache();
};

const requireAdmin = (auth: AuthContext): void => {
    if (!auth.scopes.includes("admin")) {
        throw new AuthorizationError("Only an administrator can manage the desktop helper");
    }
};

export const desktopStatus = (auth: AuthContext): DesktopStatus => {
    requireAdmin(auth);

    const activity = stageRepo.desktopActivity(stage().name);

    return {
        hasKey: settingRepo.get<string | null>(SETTING_KEYS.desktopKeyHash, null) !== null,
        lastSeenAt: activity.lastAt,
        lastDay: { done: activity.done, empty: activity.empty, failed: activity.failed },
    };
};

/**
 * A new key, shown once. Making one retires the last: there is one helper, and a key that might
 * have been seen somewhere is replaced rather than joined by another.
 */
export const makeDesktopKey = (auth: AuthContext): DesktopKey => {
    requireAdmin(auth);

    const key = `${DESKTOP_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;

    settingRepo.set(SETTING_KEYS.desktopKeyHash, hashDesktopKey(key));

    return { key };
};
