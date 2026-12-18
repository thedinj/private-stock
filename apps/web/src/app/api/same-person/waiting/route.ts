import { NextResponse } from "next/server";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { samePersonWaiting } from "@/lib/services/samePersonService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * How many pairs in this room wait for a decision (§5f "One person, two tags"): what the Review
 * link says. A count of a table of a dozen rows, so cheap enough for every page.
 */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);

        return NextResponse.json(samePersonWaiting(auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
