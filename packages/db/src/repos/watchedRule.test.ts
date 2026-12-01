import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * "Watched" is decided in one place: `WATCHED` in `userMediaRepo.ts` (§14b).
 *
 * It is thirty seconds of playback *or a rating*, and the second half lives only in that
 * fragment. A query that tests `um."watchedAt"` by hand silently goes back to the old rule --
 * the count and the list it opens disagree by every item rated and never played for thirty
 * seconds, which reads as a filter that is a little bit wrong rather than as a bug. So this
 * walks the repos and fails on one.
 */
describe("the watched rule", () => {
    it("is only ever tested through WATCHED", () => {
        const dir = fileURLToPath(new URL(".", import.meta.url));
        const offenders = readdirSync(dir)
            .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
            .filter((name) => name !== "userMediaRepo.ts")
            .filter((name) => /\."watchedAt"\s+IS\b/.test(readFileSync(join(dir, name), "utf8")));

        expect(offenders).toEqual([]);
    });
});
