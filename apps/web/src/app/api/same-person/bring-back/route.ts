import { NextResponse } from "next/server";

import { samePersonBringBackSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { bringBackSamePerson } from "@/lib/services/samePersonService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** A decided pair back to Waiting (§5f "One person, two tags"). Admin only -- see the service. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);

        bringBackSamePerson(samePersonBringBackSchema.parse(await request.json()), auth);

        return NextResponse.json({ ok: true });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
