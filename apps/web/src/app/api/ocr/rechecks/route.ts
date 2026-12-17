import { NextResponse } from "next/server";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { listRechecks } from "@/lib/services/ocrCorrectionService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Accept corrections whose reading as it was names somebody now: "Read right after all?" (§5d). */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);

        return NextResponse.json(listRechecks(auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
