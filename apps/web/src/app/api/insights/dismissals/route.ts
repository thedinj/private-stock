import { NextResponse } from "next/server";

import { insightDismissalSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { setDismissed } from "@/lib/services/insightService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Put an entry away on one Insights list (§14i), so it stops coming back there. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const body = insightDismissalSchema.parse(await request.json());

        return NextResponse.json(setDismissed(body, true, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}

/** Bring a put-away entry back. */
export async function DELETE(request: Request) {
    try {
        const auth = await requireAuth(request);
        const body = insightDismissalSchema.parse(await request.json());

        return NextResponse.json(setDismissed(body, false, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
