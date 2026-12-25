import { NextResponse } from "next/server";

import { carriedKeywordsQuerySchema, tagSelectionChangeSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { countSelectionItems, deleteTags, publishTags } from "@/lib/services/tagService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** How many items carry any of the ticked tags, for the confirmation (§6). */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const { ids } = carriedKeywordsQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(countSelectionItems(ids, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}

/** Publishes or deletes several tags at once, all or none (§6 "Tidying the vocabulary"). */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const { action, tagIds } = tagSelectionChangeSchema.parse(await request.json());

        return NextResponse.json(
            action === "publish" ? publishTags(tagIds, auth) : deleteTags(tagIds, auth)
        );
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
