import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";

import { initializeDatabase } from "./init.js";
import { down, up } from "./migrations/20261211_120000_pour_on_request.js";

describe("the daily pours, given ids of their own", () => {
    it("keeps every one, and goes back to one a day", () => {
        const db = new Database(":memory:");

        initializeDatabase(db);
        db.pragma("foreign_keys = OFF");
        down(db);

        const insert = db.prepare(
            `INSERT INTO "DailyPour" ("userId", "domain", "day", "itemsJson", "createdAt")
             VALUES ('u1', ?, ?, ?, ?)`
        );

        insert.run("cellar", "2026-12-10", "[1]", "2026-12-10 20:00:00");
        insert.run("family", "2026-12-10", "[2]", "2026-12-10 21:00:00");

        up(db);

        const pours = () =>
            db
                .prepare(`SELECT "domain", "itemsJson", "createdAt" FROM "Pour" ORDER BY "domain"`)
                .raw()
                .all();

        expect(pours()).toEqual([
            ["cellar", "[1]", "2026-12-10 20:00:00"],
            ["family", "[2]", "2026-12-10 21:00:00"],
        ]);

        up(db);
        expect(pours()).toHaveLength(2);

        // A second pour the same day: the later one stands for it.
        db.prepare(
            `INSERT INTO "Pour" ("id", "userId", "domain", "itemsJson", "createdAt")
             VALUES ('p3', 'u1', 'cellar', '[3]', '2026-12-10 22:00:00')`
        ).run();
        down(db);

        expect(
            db
                .prepare(`SELECT "domain", "itemsJson" FROM "DailyPour" ORDER BY "domain"`)
                .raw()
                .all()
        ).toEqual([
            ["cellar", "[3]"],
            ["family", "[2]"],
        ]);
    });
});
