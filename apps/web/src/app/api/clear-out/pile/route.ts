import { NextResponse } from "next/server";

import { clearOutPileQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { getPile } from "@/lib/services/clearOutService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** A page of Clearing out's pile, with its summary and the low-resolution count (§10j). Admin. */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const query = clearOutPileQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(getPile(query, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
