import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { deletePour, getPour, pourAnother } from "@/lib/services/pourService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

const pourQuerySchema = z.object({ id: z.string().max(64).optional() });
const pourDeleteSchema = z.object({ id: z.string().min(1).max(64) });
const pourAskSchema = z.object({ first: z.boolean().optional() });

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

/**
 * Pours one (§14j): a fresh thirty, beside any already poured this evening -- or, with `first`,
 * this evening's if there is one. Asked while one is dealing, it answers with that one.
 */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        // A page loaded before `first` existed asks with no body.
        const { first } = pourAskSchema.parse(await request.json().catch(() => ({})));

        return NextResponse.json(await pourAnother(auth, { first }), { status: 201 });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}

/** Forgets one of the viewer's pours in this room, and answers with the room as it is then. */
export async function DELETE(request: Request) {
    try {
        const auth = await requireAuth(request);
        const { id } = pourDeleteSchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(await deletePour(auth, id));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
