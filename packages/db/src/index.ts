export {
    db,
    getDb,
    openDatabase,
    applyPragmas,
    checkpointWal,
    isBusyError,
    withBusyTimeout,
    enableSqlTally,
    takeSqlTally,
    type Db,
} from "./db.js";
export { writeDiagnostic } from "./diagnosticLog.js";
export { HAS_RELEASED } from "./released.js";
export { join, read, reads, runNow, type ReadName, type ReadPlan } from "./reads.js";
export { runOffThread } from "./readPool.js";
export { warmHotTables } from "./warmUp.js";
export { lastNightly, nightlyDue } from "./backup.js";
export * from "./repos/index.js";
export { knownText } from "./knownText.js";
export { generateBaseline, renderSchemaSql, BASELINE_PATH } from "./baseline.js";
export { initializeDatabase } from "./init.js";
/**
 * The migration runner is deliberately NOT re-exported here.
 *
 * It loads migration files through a computed `import()`, which a bundler cannot analyse
 * statically — pulling it into the Next build produces a "Critical dependency: the request
 * of a dependency is an expression" warning and drags the whole `migrations/` directory into
 * the server bundle for no reason. Nothing in the web app runs migrations; the CLI does, and
 * it imports `./migrate` directly.
 */
