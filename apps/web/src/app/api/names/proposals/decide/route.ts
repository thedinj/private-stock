import { NextResponse } from "next/server";

import { nameProposalDecideSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { decideProposal } from "@/lib/services/nameProposalService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Later, or Not a name. (§5d "New names"). Admin only -- see the service. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const body = nameProposalDecideSchema.parse(await request.json());

        await decideProposal(body, auth);

        return NextResponse.json({ ok: true });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
