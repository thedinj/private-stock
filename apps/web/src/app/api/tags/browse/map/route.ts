import { NextResponse } from "next/server";

import { tagMapQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { mapTagsOffThread } from "@/lib/services/tagService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * Every tag of one facet the filters leave, as figures for the map (§6 "The map"): what
 * `/api/tags/browse` asks, without the page, the order or the strips. Any signed-in user.
 */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const params = Object.fromEntries(new URL(request.url).searchParams);

        return NextResponse.json(
            await mapTagsOffThread(tagMapQuerySchema.parse(params), auth, request.signal)
        );
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
