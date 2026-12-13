import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A full name on screen (§5d): accepted once, as a rule, for the items not refused -- and only
 * with the switch on.
 */

let enabled = true;
let calls: unknown[][] = [];
let refused: string[] = [];

const PAIRS = [
    {
        id: "full",
        tagId: "jane",
        tagName: "Jane Smith",
        tagKind: "performer",
        kind: "contains",
        matchedText: "JANE SMITH",
    },
    {
        id: "short",
        tagId: "kim",
        tagName: "Kim",
        tagKind: "performer",
        kind: "exact",
        matchedText: "KIM",
    },
    // One word, and nobody has tagged them yet: no longer held back for that (2026-12-13).
    {
        id: "handle",
        tagId: "sola",
        tagName: "solazola",
        tagKind: "performer",
        kind: "exact",
        matchedText: "SOLAZOLA",
    },
    {
        id: "site",
        tagId: "vale",
        tagName: "brightvale",
        tagKind: "source",
        kind: "contains",
        matchedText: "brightvale",
    },
];

let filenameReads = 0;

vi.mock("@private-stock/db", () => ({
    db: { transaction: (run: () => void) => run },
    settingRepo: { get: () => ({ enabled, byUserId: "admin", since: null }) },
    nameAutoTagRepo: {
        candidates: () => {
            filenameReads += 1;
            return [];
        },
        performers: (tagIds: string[]) =>
            tagIds.includes("sola")
                ? [{ tagId: "sola", earned: 0, refused: false, clash: false }]
                : [],
    },
    faceDecisionRepo: { record: (_: unknown, run: () => void) => run() },
    searchRepo: { requestReindex: () => undefined },
    changeLogRepo: { recordMany: () => undefined },
    tagBatchRepo: {
        applyAssignments: (input: { source: string; assignments: { mediaId: string }[] }) => {
            calls.push(["tag", input.source, ...input.assignments.map((row) => row.mediaId)]);

            return { batchId: "b1", assigned: input.assignments.length };
        },
    },
    ocrTagMatchRepo: {
        untouchedNames: () => PAIRS,
        pendingMediaIds: () => ["m1", "m2"],
        refusedOf: () => refused,
        addSkips: (id: string, mediaIds: string[]) => calls.push(["skip", id, ...mediaIds]),
        decide: (...args: unknown[]) => calls.push(["decide", ...args]),
        pairsTouching: () => [],
        recountPending: () => 0,
    },
}));

const { runNameAutoTag, runScreenNames } = await import("./nameAutoTag.js");

beforeEach(() => {
    enabled = true;
    calls = [];
    refused = [];
    filenameReads = 0;
    vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("a full name on screen", () => {
    it("is accepted as a rule, leaving out the items refused, and a short name is not", async () => {
        refused = ["m2"];
        await runNameAutoTag();

        expect(calls).toEqual([
            ["skip", "full", "m2"],
            ["tag", "ocr", "m1"],
            ["decide", ["full"], "accepted", "admin", "b1"],
            ["skip", "handle", "m2"],
            ["tag", "ocr", "m1"],
            ["decide", ["handle"], "accepted", "admin", "b1"],
            ["skip", "site", "m2"],
            ["tag", "ocr", "m1"],
            ["decide", ["site"], "accepted", "admin", "b1"],
        ]);
    });

    it("makes no rule where every item was refused", async () => {
        refused = ["m1", "m2"];
        await runNameAutoTag();

        expect(calls).toEqual([
            ["skip", "full", "m1", "m2"],
            ["skip", "handle", "m1", "m2"],
            ["skip", "site", "m1", "m2"],
        ]);
    });

    it("is accepted as text is read, without the filename pass", async () => {
        await runScreenNames();

        expect(calls.filter((call) => call[0] === "decide").map((call) => call[1])).toEqual([
            ["full"],
            ["handle"],
            ["site"],
        ]);
        expect(filenameReads).toBe(0);
    });

    it("does nothing with the switch off", async () => {
        enabled = false;
        await runNameAutoTag();
        await runScreenNames();

        expect(calls).toEqual([]);
    });
});
