import { NextResponse } from "next/server";

import { clipSelectionSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { deleteClips } from "@/lib/services/clipService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Discard ticked clips, all yours or none (§14e "A clip's tile"). */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const body = clipSelectionSchema.parse(await request.json());

        return NextResponse.json(deleteClips(body, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
