import { NextResponse } from "next/server";

import { tagBrowseQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { browseTagsOffThread } from "@/lib/services/tagService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * One facet, a page of tags at a time, each with a filmstrip (§6 "Tags").
 *
 * Only tags that carry something, unless `unused` asks for those that carry nothing. Any signed-in user: the library's tags and the caller's own, or one of
 * the two by `scope`.
 */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const params = Object.fromEntries(new URL(request.url).searchParams);

        return NextResponse.json(
            await browseTagsOffThread(tagBrowseQuerySchema.parse(params), auth, request.signal)
        );
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
