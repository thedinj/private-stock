import { NextResponse } from "next/server";

import { tagProfileQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { getTagPeekOffThread } from "@/lib/services/tagService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * A tag at a glance, for the card that opens over its name (§6 "A tag's peek card"): who or
 * what it is, the viewer's ratings of it against the room's, and their best-rated few.
 *
 * Read off the thread (§20): it is asked for on a hover, and a hover must never hold up a page.
 * `seed` is the visit's, so the strip's top-up matches the tag page. Visibility is the
 * profile's -- a private tag is a 404 to anybody but its owner, a tag of another room to all.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { id } = await context.params;
        const { seed } = tagProfileQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(await getTagPeekOffThread(id, seed, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
