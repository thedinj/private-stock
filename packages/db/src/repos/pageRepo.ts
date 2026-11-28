import { db } from "../db.js";

/**
 * Where tables sit in the database file, page by page (§20 "The hot tables stay in memory").
 *
 * Read from `dbstat`, which walks every page of each b-tree it is asked about -- so asking is
 * itself a full read of them, and runs on a reader thread (`reads.ts`). One b-tree at a time, by
 * name: a `name` the virtual table cannot match against its index of names is a walk of the whole
 * file.
 */

export interface TablePages {
    pageSize: number;
    /** Every page of the tables and their indexes, ascending. */
    pages: number[];
}

/** The pages of `tables` and of every index on them. */
export const pagesOf = (tables: readonly string[]): TablePages => {
    const trees = db
        .prepare(
            `SELECT "name" FROM sqlite_schema
             WHERE "type" IN ('table', 'index')
               AND "tbl_name" IN (${tables.map(() => "?").join(", ")})`
        )
        .pluck()
        .all(...tables) as string[];
    const pagesOfTree = db.prepare(`SELECT "pageno" FROM dbstat WHERE "name" = ?`).pluck();
    const pages = trees.flatMap((name) => pagesOfTree.all(name) as number[]);

    return {
        pageSize: db.pragma("page_size", { simple: true }) as number,
        pages: pages.sort((a, b) => a - b),
    };
};
