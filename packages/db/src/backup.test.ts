import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";

import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BACKUPS_KEPT, backupName, backupsToPrune, makeBackup, nightlyDue } from "./backup.js";

const day = (n: number): Date => new Date(Date.UTC(2026, 0, n, 7));

describe("which copies go", () => {
    it("keeps the newest of each kind and the newest of every month", () => {
        const nightly = Array.from({ length: 90 }, (_, i) => backupName("nightly", day(i + 1)));
        const gone = backupsToPrune(nightly);
        const kept = nightly.filter((name) => !gone.includes(name));

        // 90 days from 1 January: the last fortnight of March, and the ends of two months.
        expect(kept).toHaveLength(BACKUPS_KEPT.nightly + 2);
        expect(kept).toContain(backupName("nightly", new Date(Date.UTC(2026, 0, 31, 7))));
        expect(kept).toContain(backupName("nightly", new Date(Date.UTC(2026, 1, 28, 7))));
        expect(kept).toContain(nightly.at(-1));
    });

    it("counts the kinds apart, and never touches a name that is not its own", () => {
        const boots = Array.from({ length: 12 }, (_, i) => backupName("pre-migration", day(i + 1)));
        const others = ["pre-stash-ratings-2026-10-04T17-05-02-827Z.db", "notes.txt", "x.db"];

        expect(backupsToPrune([...others, ...boots, backupName("nightly", day(1))]).sort()).toEqual(
            boots.slice(0, 2)
        );
    });
});

describe("when a night's copy is due", () => {
    const at = (date: number, hour: number): Date => new Date(2026, 5, date, hour);

    it("is once from one in the morning, and as soon as it can be after a missed night", () => {
        expect(nightlyDue(null, at(10, 12))).toBe(true);
        expect(nightlyDue(at(9, 1), at(10, 0))).toBe(false);
        expect(nightlyDue(at(9, 1), at(10, 1))).toBe(true);
        expect(nightlyDue(at(10, 1), at(10, 23))).toBe(false);
        expect(nightlyDue(at(7, 1), at(10, 0))).toBe(true);
    });
});

describe("making a copy", () => {
    let directory: string;
    let source: string;

    beforeEach(() => {
        directory = mkdtempSync(path.join(tmpdir(), "ps-backup-"));
        source = path.join(directory, "live.sqlite");
        const db = new Database(source);
        db.exec(`CREATE TABLE "T" ("a" TEXT); INSERT INTO "T" VALUES ('kept')`);
        db.close();
    });

    afterEach(() => rmSync(directory, { recursive: true, force: true }));

    it("leaves a whole copy, no partial one, and clears what it lets go", () => {
        const cutOff = `${backupName("nightly", day(1))}.partial`;
        writeFileSync(path.join(directory, cutOff), "half");
        for (let i = 1; i <= 11; i++) {
            writeFileSync(path.join(directory, backupName("pre-migration", day(i))), "");
        }

        const { name, pruned } = makeBackup(source, directory, "nightly", day(20));
        const copy = new Database(path.join(directory, name), { readonly: true });

        expect(copy.prepare(`SELECT "a" FROM "T"`).pluck().get()).toBe("kept");
        copy.close();
        expect(pruned).toBe(1);
        expect(readdirSync(directory).filter((file) => file.endsWith(".partial"))).toEqual([]);
    });

    it("deletes nothing when the copy fails", () => {
        for (let i = 1; i <= 12; i++) {
            writeFileSync(path.join(directory, backupName("nightly", day(i))), "");
        }
        writeFileSync(source, "not a database, and long enough to be looked at as one".repeat(40));
        const before = readdirSync(directory).sort();

        expect(() => makeBackup(source, directory, "pre-migration", day(20))).toThrow();
        expect(
            readdirSync(directory)
                .filter((f) => !f.endsWith(".partial"))
                .sort()
        ).toEqual(before);
    });
});
