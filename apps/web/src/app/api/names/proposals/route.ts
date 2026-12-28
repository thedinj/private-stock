import { NextResponse } from "next/server";

import { nameProposalQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { listProposals } from "@/lib/services/nameProposalService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** One list of New names (§5d "New names"), a page at a time. Admin only -- see the service. */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const params = Object.fromEntries(new URL(request.url).searchParams);

        return NextResponse.json(
            await listProposals(nameProposalQuerySchema.parse(params), auth, request.signal)
        );
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
