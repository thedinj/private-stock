import { NextResponse } from "next/server";

import { samePersonDecideSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { decideSamePerson } from "@/lib/services/samePersonService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** Later, or Different people, of a pair (§5f "One person, two tags"). Admin only -- see the service. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);

        decideSamePerson(samePersonDecideSchema.parse(await request.json()), auth);

        return NextResponse.json({ ok: true });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
