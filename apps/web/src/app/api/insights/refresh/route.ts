import { NextResponse } from "next/server";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { refreshInsights } from "@/lib/services/insightService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Ask for a new pass now (§14i): requested work, so it runs while you are here. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);

        return NextResponse.json(refreshInsights(auth), { status: 202 });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
