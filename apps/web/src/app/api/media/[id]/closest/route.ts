import { NextResponse } from "next/server";

import { closestFrameQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { closestFrame } from "@/lib/services/lookService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * The one frame most like `?at=` of this item, in another item (§5e "The jump and the
 * neighbourhood"), skipping `?skip=` and every copy of it.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { id } = await context.params;
        const query = closestFrameQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(closestFrame(id, query.at ?? null, query.skip, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
