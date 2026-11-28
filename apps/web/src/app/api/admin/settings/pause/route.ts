import { NextResponse } from "next/server";

import { requireAuth, requireScope } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { loadProcessingPause } from "@/lib/services/settingsService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * Whether processing is paused by hand (§7b), alone: one setting row, for the admin sidebar on
 * every page. The whole of `/api/admin/settings` counted the items each switched-off stage is
 * waiting on to say it (§20 "Counts nobody acts on"). Changed through that route's PUT.
 */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        requireScope(auth, "admin");

        return NextResponse.json(loadProcessingPause());
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
