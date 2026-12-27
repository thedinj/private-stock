import { describe, expect, it } from "vitest";

import {
    OCR_CONFIDENCE_MIN,
    OCR_MAX_FRAMES,
    OCR_OCCURRENCES_MIN,
    isWorthStoring,
    ocrFramePlan,
    type ReconciledText,
} from "./ocr.js";
import { OCR_SETTINGS, ocrRecipe, ocrSettingsSchema } from "./ocrSettings.js";

/**
 * How OCR reads (§5d "How OCR reads is fixed"). Pinned whole, so changing any of it is a
 * deliberate recalibration with a new revision, not a stray edit.
 */
describe("OCR settings", () => {
    const defaults = OCR_SETTINGS;

    it("reads with the production calibration", () => {
        expect(defaults.confidenceMin).toBe(OCR_CONFIDENCE_MIN);
        expect(defaults.occurrencesMin).toBe(OCR_OCCURRENCES_MIN);
        expect(defaults.maxFrames).toBe(OCR_MAX_FRAMES);
        expect(defaults.psm).toBe(6);
        expect(defaults.frameWidth).toBe(1600);
        expect(defaults.contrast).toBe(true);

        // The production calibration of 2026-10-02, revision 1. A change here is a
        // recalibration: it needs a new revision, and its reason in §5d.
        expect(defaults).toEqual({
            confidenceMin: 0.5,
            occurrencesMin: 2,
            minLength: 4,
            probeFrames: 6,
            burstSeconds: 30,
            burstEverySeconds: 3,
            sweepEverySeconds: 300,
            maxFrames: 40,
            confirmedOccurrences: 6,
            psm: 6,
            frameWidth: 1600,
            contrast: true,
        });

        // The plan from these settings is the plan from none at all.
        for (const duration of [null, 5_000, 90_000, 2 * 60 * 60 * 1000]) {
            expect(ocrFramePlan(duration, defaults)).toEqual(ocrFramePlan(duration));
        }
    });

    it("changes the plan when the sampling changes", () => {
        const twoHours = 2 * 60 * 60 * 1000;
        const sparse = ocrFramePlan(twoHours, { ...defaults, sweepEverySeconds: 600 });
        const capped = ocrFramePlan(twoHours, { ...defaults, maxFrames: 10 });

        expect(sparse.sweep.length).toBeLessThan(ocrFramePlan(twoHours, defaults).sweep.length);
        expect(capped.probe.length + capped.burst.length + capped.sweep.length).toBeLessThanOrEqual(
            10
        );
    });

    it("applies the storage floors it is given", () => {
        const finding = { confidence: 0.5, occurrences: 3 } as ReconciledText;

        expect(isWorthStoring(finding)).toBe(true);
        expect(isWorthStoring(finding, { confidenceMin: 0.6, occurrencesMin: 1 })).toBe(false);
        expect(isWorthStoring(finding, { confidenceMin: 0.1, occurrencesMin: 4 })).toBe(false);
    });

    it("is what the desktop helper accepts with its work", () => {
        expect(ocrSettingsSchema.parse(OCR_SETTINGS)).toEqual(OCR_SETTINGS);
    });

    it("records the revision production saved these values as", () => {
        // Anything else makes every item already read look like it was read another way, and a
        // byte-identical copy of one is then read again rather than borrowed from (§10f).
        expect(ocrRecipe("video")).toBe("settings-1");
        expect(ocrRecipe("image")).toBe("settings-1+photo-1");
    });
});
