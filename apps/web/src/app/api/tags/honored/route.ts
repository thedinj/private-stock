import { NextResponse } from "next/server";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { honoredTags } from "@/lib/services/tagService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** The tags this viewer has honored in this room (§6 "Honors"), for every heart that draws one. */
export async function GET(request: Request) {
    try {
        return NextResponse.json(honoredTags(await requireAuth(request)));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
