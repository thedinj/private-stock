import { NextResponse } from "next/server";

import { nameProposalAddSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { addProposal } from "@/lib/services/nameProposalService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Add a proposed name: a performer or source, and the items that show it tagged. (§5d "New names"). Admin only -- see the service. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const body = nameProposalAddSchema.parse(await request.json());

        return NextResponse.json(await addProposal(body, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
