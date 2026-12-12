import { NextResponse } from "next/server";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { makeDesktopKey } from "@/lib/services/desktopOcrService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** A new key for the desktop helper, shown once; the last one stops working (§5d). Admin only. */
export async function POST(request: Request) {
    let userId: string | undefined;

    try {
        const auth = await requireAuth(request);
        userId = auth.userId;

        return NextResponse.json(makeDesktopKey(auth));
    } catch (error) {
        return toErrorResponse(error, request, { userId });
    }
}
