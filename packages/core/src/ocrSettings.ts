import { z } from "zod";

import type { MediaKind } from "./domain.js";
import {
    OCR_BURST_EVERY_MS,
    OCR_BURST_WINDOW_MS,
    OCR_CONFIDENCE_MIN,
    OCR_CONFIRMED_OCCURRENCES,
    OCR_MAX_FRAMES,
    OCR_MIN_LENGTH,
    OCR_OCCURRENCES_MIN,
    OCR_PROBE_FRAMES,
    OCR_SWEEP_EVERY_MS,
} from "./ocr.js";

/**
 * How OCR reads (§5d "How OCR reads is fixed").
 *
 * Constants, not settings: they were an administrator's to change until 2026-12-27, were
 * calibrated on the production library on 2026-10-02, and were never touched again. The schema
 * is here because the desktop helper is sent them with its work, and checks what it is sent.
 *
 *  - **Storage floors** decide how much of what was read is kept.
 *  - **Sampling** decides how many frames are read, and where: CPU against the chance of
 *    catching text.
 *  - **Recognition** decides how each frame is read. The biggest lever on watermark quality.
 */
export const ocrSettingsSchema = z.object({
    // ─── Storage floors ───
    /** A finding below this elected confidence is not stored. */
    confidenceMin: z.number().min(0).max(1),
    /** A finding seen in fewer frames than this is not stored. Videos only. */
    occurrencesMin: z.number().int().min(1),
    /** A shorter string is not stored: two letters are noise far more often than words. */
    minLength: z.number().int().min(1),

    // ─── Sampling ───
    /** Frames in the cheap first pass that decides whether an item has text at all. */
    probeFrames: z.number().int().min(2),
    /** How much of the opening is read densely, where title and name cards are. */
    burstSeconds: z.number().int().min(0),
    burstEverySeconds: z.number().int().min(1),
    /** How often the rest is sampled, looking for a watermark that persists. */
    sweepEverySeconds: z.number().int().min(1),
    /** The most frames read from one item, whatever its length. */
    maxFrames: z.number().int().min(1),
    /** Frames a string must be seen in before the sweep stops looking. */
    confirmedOccurrences: z.number().int().min(2),

    // ─── Recognition ───
    /**
     * Tesseract's page segmentation mode. 6 assumes one uniform block, 11 finds sparse text
     * anywhere. At 1280 wide without the contrast stretch 11 was better; at 1600 with it, the
     * production calibration chose 6. Photographs are read in 11 whatever this says.
     */
    psm: z.number().int(),
    /**
     * Frames are scaled to this width before reading. Tesseract slows with resolution and
     * gains nothing on large text, while narrower starts to thin a small watermark out of
     * legibility.
     */
    frameWidth: z.number().int().min(640),
    /** A stronger contrast stretch and sharpen before reading, for faint watermarks. */
    contrast: z.boolean(),
});
export type OcrSettings = z.infer<typeof ocrSettingsSchema>;

/** The production calibration of 2026-10-02. Changing any of it means a new `OCR_REVISION`. */
export const OCR_SETTINGS: OcrSettings = {
    confidenceMin: OCR_CONFIDENCE_MIN,
    occurrencesMin: OCR_OCCURRENCES_MIN,
    minLength: OCR_MIN_LENGTH,
    probeFrames: OCR_PROBE_FRAMES,
    burstSeconds: OCR_BURST_WINDOW_MS / 1000,
    burstEverySeconds: OCR_BURST_EVERY_MS / 1000,
    sweepEverySeconds: OCR_SWEEP_EVERY_MS / 1000,
    maxFrames: OCR_MAX_FRAMES,
    confirmedOccurrences: OCR_CONFIRMED_OCCURRENCES,
    psm: 6,
    frameWidth: 1600,
    contrast: true,
};

/**
 * Which calibration `OCR_SETTINGS` is, recorded on every OCR outcome as its recipe (§7b).
 *
 * 1 because that is the revision production saved these values as, so what was read before they
 * became constants and what is read after say the same thing.
 */
const OCR_REVISION = 1;

/** How photographs are read (§5d "Photographs"): change it, and only they are out of date. */
const STILL_RECIPE = "photo-1";

/**
 * The recipe an OCR outcome records: which calibration produced it, and for a photograph,
 * which way of reading photographs.
 */
export const ocrRecipe = (kind: MediaKind): string =>
    `settings-${OCR_REVISION}${kind === "image" ? `+${STILL_RECIPE}` : ""}`;

/** What an outcome with no recorded recipe was produced by: a reading from before revisions. */
export const OCR_RECIPE_UNRECORDED = "settings-0";
