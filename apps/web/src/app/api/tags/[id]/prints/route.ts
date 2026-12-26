import { NextResponse } from "next/server";

import { tagProfileQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { getTagPrints } from "@/lib/services/tagPrintService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * The three prints at the top of a tag's page (§6 "A tag's prints").
 *
 * Their own request, so the page's words never wait for its pictures, and new prints can be drawn
 * without asking for the page again. A private tag is a 404 to anybody but its owner.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { id } = await context.params;
        const { seed } = tagProfileQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(await getTagPrints(id, seed, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
