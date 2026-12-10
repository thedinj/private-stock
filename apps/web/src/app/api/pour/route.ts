import { NextResponse } from "next/server";
import { z } from "zod";

import { pourDaySchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { getPour } from "@/lib/services/pourService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

const pourQuerySchema = z.object({ day: pourDaySchema.optional() });

/**
 * A day's pour in this room (§14j): today's, dealt on the first ask of the day, or one of the
 * last month's as it was poured.
 */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const { day } = pourQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(await getPour(auth, day));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
