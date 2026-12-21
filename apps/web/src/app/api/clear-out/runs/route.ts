import { NextResponse } from "next/server";

import { clearOutStartInputSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { startClearOut } from "@/lib/services/clearOutService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * Starts a send to the bin: a pile, or a performer's nuke (§10j). Needs `admin` and `delete`.
 * Nothing is deleted here; the page then asks for batches.
 */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);

        return NextResponse.json(
            startClearOut(clearOutStartInputSchema.parse(await request.json()), auth)
        );
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
