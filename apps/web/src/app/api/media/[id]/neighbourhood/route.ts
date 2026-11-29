import { NextResponse } from "next/server";

import { neighbourhoodQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { neighbourhood } from "@/lib/services/neighbourhoodService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * The rings around `?at=` of this item (§5e "The jump and the neighbourhood"): near by look, by
 * tags, or by both (`?mode=`, "all" when absent).
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { id } = await context.params;
        const query = neighbourhoodQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(
            await neighbourhood(id, query.at ?? null, query.mode, auth, request.signal)
        );
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
