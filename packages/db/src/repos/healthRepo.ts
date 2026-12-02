import { db } from "../db.js";

/**
 * What the health check asks of the database (`/api/health`): that it opens and has been
 * migrated. On a reader thread (`reads.ts`), because on the NAS even this one-page count took
 * up to 1.5 s while the disk was busy, and on the web's thread that was every request waiting
 * on Docker's health check (2026-12-01, `[stall]`).
 */
export const migrationCount = (): number =>
    db.prepare(`SELECT count(*) FROM "_migrations"`).pluck().get() as number;
