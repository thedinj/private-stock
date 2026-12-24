import { NextResponse } from "next/server";

import { changeTagKeywordsSchema, keywordsInUseQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { changeTagKeywords, listKeywordsInUse } from "@/lib/services/tagKeywordService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * Keywords on performers and sources (§6 "Keywords on performers and sources").
 *
 * GET says which keywords are on any performer, or any source, for the filters to offer; POST puts
 * some on, or takes some off, one performer or several.
 */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const { kind } = keywordsInUseQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(listKeywordsInUse(kind, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}

export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const body = changeTagKeywordsSchema.parse(await request.json());

        return NextResponse.json(changeTagKeywords(body, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
