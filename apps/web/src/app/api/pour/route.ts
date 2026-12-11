import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { getPour, pourAnother } from "@/lib/services/pourService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

const pourQuerySchema = z.object({ id: z.string().max(64).optional() });

/**
 * A pour in this room (§14j): the one named, or this evening's latest -- null when none has been
 * asked for. Reading never deals one.
 */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const { id } = pourQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));

        return NextResponse.json(await getPour(auth, id));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}

/** Pours one (§14j): a fresh thirty, beside any already poured this evening. */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);

        return NextResponse.json(await pourAnother(auth), { status: 201 });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
