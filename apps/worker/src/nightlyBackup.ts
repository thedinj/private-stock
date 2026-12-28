import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

import { dataPaths, loadConfig } from "@private-stock/core/server";
import { lastNightly, nightlyDue } from "@private-stock/db";

/** How often the worker asks whether a night's copy is owed. */
export const BACKUP_CHECK_MS = 10 * 60 * 1000;

/** How long a copy may be put off for somebody using the site before it is made regardless. */
const PUT_OFF_AT_MOST_MS = 36 * 60 * 60 * 1000;

let running = false;

/**
 * The night's copy of the database (§13), when one is owed: after one in the morning, once nobody
 * is here, and after a missed night as soon as the worker is back. The directory says when the last
 * was made, so a restart neither forgets one nor makes a second.
 *
 * In a process of its own (`packages/db/src/cli/backup.ts`): the copy is one synchronous read of
 * the whole database, and this process has heartbeats to keep.
 */
export const backUpWhenDue = (somebodyHere: () => boolean): void => {
    const last = lastNightly(dataPaths(loadConfig()).backups);
    const overdue = last === null || Date.now() - last.getTime() > PUT_OFF_AT_MOST_MS;

    if (running || !nightlyDue(last, new Date()) || (somebodyHere() && !overdue)) return;

    running = true;

    const script = fileURLToPath(
        new URL("./cli/backup.js", import.meta.resolve("@private-stock/db"))
    );

    execFile(process.execPath, [script, "nightly"], (error, stdout, stderr) => {
        running = false;

        if (error) console.error(`Nightly backup failed: ${stderr.trim() || error.message}`);
        else console.log(stdout.trim());
    });
};
