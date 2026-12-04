import { NextResponse } from "next/server";

import { setAsideQuerySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { setAside } from "@/lib/services/newPeopleService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** People set aside and not named since (§5f "New people"), a press at a time, the most items first. */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const query = setAsideQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(setAside(query, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
