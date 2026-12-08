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
        kind: "contains",
        matchedText: "JANE SMITH",
    },
    { id: "short", tagId: "kim", tagName: "Kim", kind: "exact", matchedText: "KIM" },
];

vi.mock("@private-stock/db", () => ({
    db: { transaction: (run: () => void) => run },
    settingRepo: { get: () => ({ enabled, byUserId: "admin", since: null }) },
    nameAutoTagRepo: { candidates: () => [], performers: () => [] },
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

const { runNameAutoTag } = await import("./nameAutoTag.js");

beforeEach(() => {
    enabled = true;
    calls = [];
    refused = [];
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
        ]);
    });

    it("makes no rule where every item was refused", async () => {
        refused = ["m1", "m2"];
        await runNameAutoTag();

        expect(calls).toEqual([["skip", "full", "m1", "m2"]]);
    });

    it("does nothing with the switch off", async () => {
        enabled = false;
        await runNameAutoTag();

        expect(calls).toEqual([]);
    });
});
