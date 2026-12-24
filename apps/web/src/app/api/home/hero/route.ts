import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { getHeroOffThread } from "@/lib/services/homeService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** `seed` names the visit, as it does for the shelves (`/api/home`). */
const heroQuerySchema = z.object({ seed: z.coerce.number().int().nonnegative().optional() });

/** The room's jumbotron (§14), apart from its shelves so neither waits for the other. */
export async function GET(request: Request) {
    try {
        const auth = await requireAuth(request);
        const { seed } = heroQuerySchema.parse(
            Object.fromEntries(new URL(request.url).searchParams)
        );

        return NextResponse.json(await getHeroOffThread(auth, seed));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
