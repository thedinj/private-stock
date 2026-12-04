import { NextResponse } from "next/server";

import { elsewhereStartSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { startElsewhere } from "@/lib/services/faceSearchService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Where else a person is seen (§5f "Elsewhere"): a search from their stored faces. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const input = elsewhereStartSchema.parse(await request.json());

        return NextResponse.json(startElsewhere(input, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
