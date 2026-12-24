import { NextResponse } from "next/server";

import { carriedKeywordsQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { listCarriedKeywords } from "@/lib/services/tagKeywordService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** The keywords a selection of performers or sources carries, and how many carry each (§6). */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const { ids } = carriedKeywordsQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(listCarriedKeywords(ids, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
