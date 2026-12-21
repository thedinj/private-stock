import { NextResponse } from "next/server";

import { clearOutSpareInputSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { setSpare } from "@/lib/services/clearOutService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Spares an item from Clearing out's piles, or takes the spare back (§10j). Admin. */
export async function PUT(request: Request) {
    try {
        const auth = await requireAuth(request);

        setSpare(clearOutSpareInputSchema.parse(await request.json()), auth);

        return NextResponse.json({ ok: true });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
