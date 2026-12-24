/**
 * `pnpm audit:serve` — the web dev server on the audit library (`auditSeed.mts`), on `pnpm dev`'s
 * port and build folder, so one or the other. No worker: it would put the invented rows right.
 */

import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

process.env.PRIVATE_STOCK_DATA_DIR = path.join(root, ".dev", "audit", "data");
process.env.PRIVATE_STOCK_MEDIA_DIR = path.join(root, ".dev", "audit", "media");

await import("../../../scripts/dev-web.mjs");
