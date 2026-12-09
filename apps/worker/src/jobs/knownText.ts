import { OCR_KNOWN_ITEMS, squashName, type KnownText } from "@private-stock/core";
import { mediaTextRepo, ocrTagMatchRepo } from "@private-stock/db";

/** Long enough that a run of photographs builds it a few times, not thousands. */
const KEPT_MS = 10 * 60_000;

let held: { at: number; known: KnownText } | null = null;

/**
 * What the library already knows (§5d "Photographs"): the names of its performers and sources, and
 * the strings read on several items. Kept a few minutes; a name coined since then is missed only
 * by the photographs read in between.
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
