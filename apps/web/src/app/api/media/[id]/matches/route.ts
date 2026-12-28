import { NextResponse } from "next/server";

import { findQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { findMatches } from "@/lib/services/findService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** What in other items matches `?at=` of this one (§5e "Find and leap"), best first. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { id } = await context.params;
        const query = findQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));

        return NextResponse.json(await findMatches(id, query, auth, request.signal));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
