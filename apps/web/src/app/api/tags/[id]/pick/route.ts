import { NextResponse } from "next/server";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { recordTagPick } from "@/lib/services/tagService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * This viewer has just filtered by the tag (§14e "Which chips a facet shows").
 *
 * Said by the panel when a chip is set, rather than read off the facets request's selection: that
 * request is a read, and it is also asked by a saved view or a shared link that nobody picked.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { id } = await context.params;

        recordTagPick(id, auth);

        return new NextResponse(null, { status: 204 });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
