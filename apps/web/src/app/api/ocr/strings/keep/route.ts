import { NextResponse } from "next/server";

import { ocrCorrectionTargetSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { keepCorrection } from "@/lib/services/ocrCorrectionService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Keep an accept's correction as right (§5d "Read right after all?"). Admin only -- see the service. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const body = ocrCorrectionTargetSchema.parse(await request.json());

        return NextResponse.json(keepCorrection(body, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
