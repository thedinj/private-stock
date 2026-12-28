/**
 * `node packages/db/dist/cli/backup.js nightly | pre-migration` — one copy of the database (§13).
 *
 * The entrypoint runs it before migrating and the worker once a night. A process of its own because
 * the copy reads the whole database synchronously, which the worker's heartbeats cannot wait for.
 */

import { dataPaths, loadConfig } from "@private-stock/core/server";

import { backupKinds, makeBackup, type BackupKind } from "../backup.js";

const kind = process.argv[2] as BackupKind;

if (!backupKinds.includes(kind)) {
    console.error(`usage: backup.js ${backupKinds.join(" | ")}`);
    process.exit(2);
}

try {
    const paths = dataPaths(loadConfig());
    const { name, bytes, pruned } = makeBackup(paths.database, paths.backups, kind);

    console.log(
        `Backed up the database to ${name} (${(bytes / 1024 / 1024).toFixed(0)} MB)` +
            (pruned > 0 ? `; ${pruned} old cop${pruned === 1 ? "y" : "ies"} cleared` : "")
    );
} catch (error) {
    console.error("Backup failed:", error);
    process.exit(1);
}
