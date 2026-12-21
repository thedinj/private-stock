import { NextResponse } from "next/server";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { getNukePreview } from "@/lib/services/clearOutService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** A performer's items as the nuke dialog lays them out (§10j). Admin. */
export async function GET(request: Request, context: { params: Promise<{ tagId: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { tagId } = await context.params;

        return NextResponse.json(getNukePreview(tagId, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
