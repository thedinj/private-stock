import { db } from "../db.js";

/** A tag's links (§6 "A tag's links"): web addresses, in the order somebody gave them. */

/** The links of a set of tags at once, keyed by tag; every tag asked for has an entry. */
export const linksByTag = (tagIds: string[]): Map<string, string[]> => {
    const byTag = new Map<string, string[]>(tagIds.map((id) => [id, []]));

    if (tagIds.length === 0) {
        return byTag;
    }

    const rows = db
        .prepare(
            `SELECT "tagId", "url" FROM "TagLink"
              WHERE "tagId" IN (SELECT value FROM json_each(?))
              ORDER BY "tagId", "position", "url"`
        )
        .all(JSON.stringify(tagIds)) as { tagId: string; url: string }[];

    for (const row of rows) {
        byTag.get(row.tagId)?.push(row.url);
    }

    return byTag;
};

/** Replaces a tag's links with exactly these, in this order: the screen edits the whole list. */
export const setLinks = (tagId: string, urls: string[]): void =>
    db.transaction((): void => {
        db.prepare(`DELETE FROM "TagLink" WHERE "tagId" = ?`).run(tagId);

        const insert = db.prepare(
            `INSERT INTO "TagLink" ("tagId", "url", "position") VALUES (?, ?, ?)`
        );

        for (const [position, url] of [...new Set(urls)].entries()) {
            insert.run(tagId, url, position);
        }
    })();

/**
 * Adds one tag's links after another's, for the tag it is being folded into. One both have stays
 * where the survivor had it. The source's own rows go with its cascade.
 */
export const carryLinks = (fromTagId: string, toTagId: string): void => {
    db.prepare(
        `INSERT OR IGNORE INTO "TagLink" ("tagId", "url", "position")
         SELECT :to, "url",
                "position" + (SELECT coalesce(max("position") + 1, 0)
                                FROM "TagLink" WHERE "tagId" = :to)
           FROM "TagLink" WHERE "tagId" = :from`
    ).run({ from: fromTagId, to: toTagId });
};
