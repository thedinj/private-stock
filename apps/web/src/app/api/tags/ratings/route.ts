import { NextResponse } from "next/server";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { getRoomRatingsOffThread } from "@/lib/services/tagService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** The viewer's ratings of the whole room, behind every tag's histogram (§6 "A tag's ratings"). */
export async function GET(request: Request) {
    try {
        return NextResponse.json(await getRoomRatingsOffThread(await requireAuth(request)));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
