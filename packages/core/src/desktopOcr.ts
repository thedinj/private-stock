import { z } from "zod";

import { ocrSettingsSchema } from "./ocrSettings.js";

/**
 * A second reading on the desktop (§5d): what the helper and the web app say to each other.
 *
 * The helper runs on another machine, during its own nightly window, with a GPU reader the NAS
 * cannot run. It asks for items, reads them through the same `runReadPlan` the `ocr` job uses,
 * and posts back what clears the floors. Everything about storing it is the web app's.
 */

/** Which engine read a stored string. Open text in the schema; this is the vocabulary. */
export const ocrReaderSchema = z.enum(["tesseract", "desktop"]);
export type OcrReader = z.infer<typeof ocrReaderSchema>;

/** The helper's credential: a bearer token beginning with this, so a leaked one is recognisable. */
export const DESKTOP_KEY_PREFIX = "psd_";

/** Items handed out per request: a few minutes' work, so a stopped helper strands little. */
export const DESKTOP_CLAIM_LIMIT = 40;

export const desktopClaimSchema = z.object({
    limit: z.coerce.number().int().min(1).max(DESKTOP_CLAIM_LIMIT).default(20),
    /** Ids the helper is still working on or has just failed to post, never offered again. */
    exclude: z.array(z.string().min(1).max(64)).max(200).default([]),
});
export type DesktopClaimInput = z.infer<typeof desktopClaimSchema>;

export const desktopItemSchema = z.object({
    mediaId: z.string(),
    kind: z.enum(["image", "video"]),
    /** The original, as the helper's machine reaches it: the library's network path (§14d). */
    path: z.string(),
    durationMs: z.number().nullable(),
});
export type DesktopItem = z.infer<typeof desktopItemSchema>;

/**
 * Why there is nothing to do right now, when there is not.
 *
 * - `off`: the stage is switched off, or no library has a network path the helper could read.
 * - `busy`: somebody is using the library, or processing is paused (§7c) -- ask again later.
 * - `done`: nothing is owed.
 */
export const desktopWaitSchema = z.enum(["off", "busy", "done"]);
export type DesktopWait = z.infer<typeof desktopWaitSchema>;

export const desktopClaimResultSchema = z.object({
    items: z.array(desktopItemSchema),
    wait: desktopWaitSchema.nullable(),
    /** The sampling and floors to read with: the `ocr` settings, so both readers plan alike. */
    settings: ocrSettingsSchema,
});
export type DesktopClaimResult = z.infer<typeof desktopClaimResultSchema>;

const boxSchema = z.object({
    x: z.number().min(-0.01).max(1.01),
    y: z.number().min(-0.01).max(1.01),
    w: z.number().min(0).max(1.01),
    h: z.number().min(0).max(1.01),
});

const textSchema = z.string().trim().min(1).max(500);

/** One reconciled string from a video, as `runReadPlan` returned it. */
export const desktopFindingSchema = z.object({
    text: textSchema,
    textNorm: z.string().max(500),
    firstAtMs: z.number().int().min(0),
    lastAtMs: z.number().int().min(0),
    confidence: z.number().min(0).max(1),
    occurrences: z.number().int().min(1),
    stability: z.number().min(0).max(1),
    box: boxSchema,
});

/** One line read off a photograph, which the web app holds up against what the library knows. */
export const desktopObservationSchema = z.object({
    text: textSchema,
    confidence: z.number().min(0).max(1),
    box: boxSchema,
});

export const desktopResultSchema = z.discriminatedUnion("outcome", [
    z.object({
        outcome: z.literal("read"),
        mediaId: z.string().min(1).max(64),
        /**
         * The reader and its models, such as `rapidocr-ppocrv5-server`. The outcome's recipe is
         * this and the settings revision, so a new model can be told from new settings.
         */
        engine: z.string().min(1).max(60),
        framesRead: z.number().int().min(0),
        /** A video's findings, reconciled and floored. */
        findings: z.array(desktopFindingSchema).max(500).optional(),
        /** A photograph's lines, raw: the still rules need the library (§5d "Photographs"). */
        observations: z.array(desktopObservationSchema).max(500).optional(),
    }),
    z.object({
        outcome: z.literal("failed"),
        mediaId: z.string().min(1).max(64),
        detail: z.string().max(500),
    }),
]);
export type DesktopResult = z.infer<typeof desktopResultSchema>;

/** What the admin page says about the helper. */
export const desktopStatusSchema = z.object({
    hasKey: z.boolean(),
    /** When the helper last posted anything. */
    lastSeenAt: z.string().nullable(),
    /** Outcomes recorded in the last day, by state. */
    lastDay: z.object({ done: z.number(), empty: z.number(), failed: z.number() }),
});
export type DesktopStatus = z.infer<typeof desktopStatusSchema>;

export const desktopKeySchema = z.object({ key: z.string() });
export type DesktopKey = z.infer<typeof desktopKeySchema>;
