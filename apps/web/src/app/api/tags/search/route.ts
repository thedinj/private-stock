import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { searchAllTagsOffThread } from "@/lib/services/tagService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

const searchQuerySchema = z.object({
    /** What somebody is typing into the any-tag box (§14 "Hotkeys", `e`). */
    q: z.string().trim().min(1).max(200),
    /** Per box: the box shows a few of each, not fifty. */
    limit: z.coerce.number().int().min(1).max(50).default(8),
});

/**
 * One name searched in every tag box at once: performers, sources, keywords and the caller's
 * private keywords, each answered as that box would answer it (`GET /api/tags?kind=&q=`).
 */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const query = searchQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(
            await searchAllTagsOffThread([query.q, auth, query.limit], request.signal)
        );
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
