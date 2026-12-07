import { NextResponse } from "next/server";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { roomOf } from "@/lib/services/room";
import { webSearchesFor } from "@/lib/services/settingsService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * This room's search engines (§6 "Searching the web for a tag"). Anyone signed in may read them;
 * an administrator saves them through `/api/admin/settings`, the one writer.
 */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);

        return NextResponse.json({ engines: webSearchesFor(roomOf(auth)) });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
