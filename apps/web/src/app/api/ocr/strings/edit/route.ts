import { NextResponse } from "next/server";

import { ocrStringEditSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { editString } from "@/lib/services/ocrCorrectionService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Correct every finding of one string, on every item it is read on (§5d). Admin only -- see the service. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const body = ocrStringEditSchema.parse(await request.json());

        return NextResponse.json(editString(body, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
