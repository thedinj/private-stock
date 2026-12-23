import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Every player is the same player (§14b "One player").
 *
 * There were three control bars, six sets of keys and two video elements with the browser's own
 * controls, each a copy that had grown apart from the others a fix at a time. Nothing fails when
 * that happens again: a second bar works, it is merely different. So this reads the source, as the
 * query keys' test does, and fails on the first sign of one.
 */

const SOURCE_ROOT = join(__dirname, "..", "..");

const walk = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const full = join(directory, entry.name);

        if (entry.isDirectory()) return walk(full);

        return /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.") ? [full] : [];
    });

/** Comments may talk about any of this; only code may not do it. */
const files = walk(SOURCE_ROOT).map((file) => ({
    name: file.slice(SOURCE_ROOT.length + 1).replace(/\\/g, "/"),
    code: readFileSync(file, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, ""),
}));

const offenders = (pattern: RegExp, allowed: readonly string[]): string[] =>
    files
        .filter(({ name, code }) => pattern.test(code) && !allowed.includes(name))
        .map(({ name }) => name);

describe("every player is the same player", () => {
    it("draws its bar with StageControls", () => {
        expect(
            offenders(/stage\/StageBar"|"\.\/StageBar"/, ["components/stage/StageControls.tsx"])
        ).toEqual([]);
    });

    it("takes its ways out from StageControls; the wall has a corner and no bar", () => {
        expect(
            offenders(/<StageCorner\b/, [
                "components/stage/StageControls.tsx",
                "components/showcase/ShowcaseStage.tsx",
            ])
        ).toEqual([]);
    });

    it("jumps and changes speed with the bar's buttons", () => {
        expect(
            offenders(/<(SkipButton|SpeedButton)\b/, ["components/stage/StageControls.tsx"])
        ).toEqual([]);
    });

    it("never falls back on the browser's controls", () => {
        // The playback check asks what this browser does with a file, so it is the browser's.
        expect(
            offenders(/<(video|ReleasingVideo)\b[^>]*\scontrols\b/, [
                "app/(app)/admin/playback-check/page.tsx",
            ])
        ).toEqual([]);
    });

    it("listens for keys through useStageKeys", () => {
        const players = files.filter(
            ({ name, code }) =>
                name !== "lib/stage/useStageKeys.ts" &&
                /<(StageControls|StageCorner|StageFrame|VideoPlayer|StillStage|ReelPlayer|TastingStage)\b/.test(
                    code
                )
        );

        expect(players.length).toBeGreaterThan(6);
        expect(
            players
                .filter(({ code }) => /addEventListener\(\s*"keydown"/.test(code))
                .map(({ name }) => name)
        ).toEqual([]);
    });

    it("stands every page's picture in StageFrame", () => {
        expect(offenders(/^\s+data-morph-stage\b/m, ["components/stage/StageFrame.tsx"])).toEqual(
            []
        );
        expect(
            offenders(/\b(useStudyRoom|useSpillLight)\(/, ["components/stage/StageFrame.tsx"])
        ).toEqual([]);
    });
});
