import { readdirSync, renameSync, rmSync, statSync } from "node:fs";
import * as path from "node:path";

import Database from "better-sqlite3";

/**
 * Copies of the database (§13): one a night, and one before every boot's migrations.
 *
 * A copy is written under another name and renamed once it is whole, so nothing that reads the
 * directory -- the desktop's nightly pull, a person restoring -- can take half of one.
 */

export const backupKinds = ["nightly", "pre-migration"] as const;
export type BackupKind = (typeof backupKinds)[number];

/** How many of each are kept, newest first, besides the newest of every month. */
export const BACKUPS_KEPT: Record<BackupKind, number> = { nightly: 14, "pre-migration": 10 };

const PARTIAL = ".partial";
const NAME = /^(nightly|pre-migration)-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.db$/;

interface Backup {
    name: string;
    kind: BackupKind;
    at: Date;
}

/** What a file in the directory is, or null for one this app did not name: those are left alone. */
const parse = (name: string): Backup | null => {
    const match = NAME.exec(name);

    if (!match) return null;

    const [, kind, year, month, day, hour, minute, second] = match;

    return {
        name,
        kind: kind as BackupKind,
        at: new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`),
    };
};

const newestFirst = (names: readonly string[], kind: BackupKind): Backup[] =>
    names
        .map(parse)
        .filter((backup): backup is Backup => backup?.kind === kind)
        .sort((a, b) => b.at.getTime() - a.at.getTime());

export const backupName = (kind: BackupKind, at: Date): string =>
    `${kind}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}.db`;

/** Which of these may go: neither among its kind's newest, nor the newest of its month. */
export const backupsToPrune = (names: readonly string[]): string[] =>
    backupKinds.flatMap((kind) => {
        const months = new Set<string>();

        return newestFirst(names, kind)
            .filter((backup, index) => {
                const month = backup.at.toISOString().slice(0, 7);
                const newestOfMonth = !months.has(month);

                months.add(month);

                return index >= BACKUPS_KEPT[kind] && !newestOfMonth;
            })
            .map((backup) => backup.name);
    });

/** When the newest nightly copy was made, or null where there is none. */
export const lastNightly = (directory: string): Date | null =>
    newestFirst(readdirSync(directory), "nightly")[0]?.at ?? null;

/** The hour, local time, a night's copy is due from: before the desktop comes for it at 02:05. */
const NIGHTLY_HOUR = 1;

/** Whether a night's copy is owed: none since the last time it was due, or none at all. */
export const nightlyDue = (last: Date | null, now: Date): boolean => {
    const due = new Date(now);

    due.setHours(NIGHTLY_HOUR, 0, 0, 0);
    if (due > now) due.setDate(due.getDate() - 1);

    return last === null || last < due;
};

/**
 * Copies the database, then clears out what the new copy lets go. Never the other way round: a
 * copy that fails throws before anything is deleted.
 *
 * `VACUUM INTO` reads one snapshot, so it is whole whatever is being written meanwhile. The nightly
 * copy is read back and checked, being the one relied on; a boot does not wait for that.
 */
export const makeBackup = (
    databasePath: string,
    directory: string,
    kind: BackupKind,
    at = new Date()
): { name: string; bytes: number; pruned: number } => {
    const name = backupName(kind, at);
    const partial = path.join(directory, `${name}${PARTIAL}`);

    // Left by a copy that was cut off, and never wanted again.
    for (const file of readdirSync(directory)) {
        if (file.endsWith(PARTIAL) && parse(file.slice(0, -PARTIAL.length))) {
            rmSync(path.join(directory, file), { force: true });
        }
    }

    const source = new Database(databasePath, { readonly: true, fileMustExist: true });

    try {
        source.prepare("VACUUM INTO ?").run(partial);
    } finally {
        source.close();
    }

    if (kind === "nightly") {
        const copy = new Database(partial, { readonly: true });

        try {
            const answer = copy.pragma("quick_check", { simple: true });

            if (answer !== "ok") throw new Error(`the copy is damaged: ${String(answer)}`);
        } finally {
            copy.close();
        }
    }

    renameSync(partial, path.join(directory, name));

    const old = backupsToPrune(readdirSync(directory));

    for (const file of old) rmSync(path.join(directory, file), { force: true });

    return { name, bytes: statSync(path.join(directory, name)).size, pruned: old.length };
};
