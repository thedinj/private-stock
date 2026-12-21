import { NextResponse } from "next/server";

import { clearOutBatchInputSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { runBatch } from "@/lib/services/clearOutService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** The next fifty items of a send, each to the bin (§10j). Needs `admin` and `delete`. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { id } = await context.params;
        const { cursor } = clearOutBatchInputSchema.parse(await request.json());

        return NextResponse.json(await runBatch(id, cursor, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
