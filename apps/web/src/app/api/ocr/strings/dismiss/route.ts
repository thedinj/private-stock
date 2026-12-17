import { NextResponse } from "next/server";

import { ocrStringDismissSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { dismissString } from "@/lib/services/ocrCorrectionService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Dismiss every finding of one string (§5d). Admin only -- see the service. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const body = ocrStringDismissSchema.parse(await request.json());

        return NextResponse.json(dismissString(body, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
