import { NextResponse } from "next/server";

import { desktopClaimSchema } from "@private-stock/core";

import { requireDesktop } from "@/lib/auth/desktopAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { claimDesktopWork } from "@/lib/services/desktopOcrService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * The desktop helper asks for its next items (§5d "A second reading on the desktop").
 *
 * A POST although it changes nothing: the helper sends the ids it already holds, which can be
 * more than a query string should carry.
 */
export async function POST(request: Request) {
    try {
        requireDesktop(request);

        return NextResponse.json(claimDesktopWork(desktopClaimSchema.parse(await request.json())));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
