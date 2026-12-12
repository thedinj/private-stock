import { OCR_KNOWN_ITEMS, squashName, type KnownText } from "@private-stock/core";
import * as mediaTextRepo from "./repos/mediaTextRepo.js";
import * as ocrTagMatchRepo from "./repos/ocrTagMatchRepo.js";

/** Long enough that a run of photographs builds it a few times, not thousands. */
const KEPT_MS = 10 * 60_000;

let held: { at: number; known: KnownText } | null = null;

/**
 * What the library already knows (§5d "Photographs"): the names of its performers and sources, and
 * the strings read on several items. Kept a few minutes; a name coined since then is missed only
 * by the photographs read in between.
 *
 * In this package because two processes read photographs: the worker's `ocr` job, and the web
 * app storing what the desktop helper read (§5d "A second reading on the desktop").
 */
export const knownText = (): KnownText => {
    if (!held || Date.now() - held.at > KEPT_MS) {
        held = {
            at: Date.now(),
            known: {
                matcher: ocrTagMatchRepo.loadMatcher(),
                strings: new Set(
                    mediaTextRepo.stringsOnItems(OCR_KNOWN_ITEMS).map((text) => squashName(text))
                ),
            },
        };
    }

    return held.known;
};
