import { NextResponse } from "next/server";

import { keywordsInUseQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { listReachableKeywords } from "@/lib/services/tagKeywordService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * The keywords any performer, or any source, has on them or on their items (§6 "Keywords, on them
 * and on their videos"): what a Tags list's keyword filter offers.
 */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const { kind } = keywordsInUseQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(await listReachableKeywords(kind, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
