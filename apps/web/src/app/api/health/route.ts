import { NextResponse } from "next/server";

import { read, runOffThread } from "@private-stock/db";

// Declared literally, never re-exported — Next reads these by static analysis and silently
// ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * Liveness and readiness in one endpoint, used by Docker's HEALTHCHECK.
 *
 * It deliberately touches the database rather than just returning 200: a container whose
 * data volume failed to mount would otherwise report healthy while being useless, and
 * Container Station would never restart it.
 *
 * On a reader thread (§20 "Reads off the thread"): asked every 30 s, it was the one request
 * guaranteed to arrive while the disk was busy with something else, and inline it held up every
 * other request for as long as the disk took to answer -- up to 1.5 s (2026-12-01).
 */
function* migrationCount() {
    return yield* read("migrationCount");
}

export async function GET() {
    const checks: Record<string, string> = {};
    let healthy = true;

    try {
        const count = await runOffThread(migrationCount());
        checks.database = "ok";
        checks.migrations = String(count);
    } catch (error) {
        healthy = false;
        checks.database = `error: ${(error as Error).message}`;
    }

    return NextResponse.json(
        {
            status: healthy ? "ok" : "degraded",
            version: process.env.npm_package_version ?? "0.0.1",
            checks,
        },
        { status: healthy ? 200 : 503 }
    );
}
