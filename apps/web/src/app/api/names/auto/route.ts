import { NextResponse } from "next/server";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { nameAutoTagPreview } from "@/lib/services/nameAutoTagService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** What names would tag by themselves now, in this room (§5d). */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);

        return NextResponse.json(nameAutoTagPreview(auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
