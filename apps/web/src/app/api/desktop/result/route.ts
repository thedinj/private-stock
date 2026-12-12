import { NextResponse } from "next/server";

import { desktopResultSchema } from "@private-stock/core";

import { requireDesktop } from "@/lib/auth/desktopAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { recordDesktopResult } from "@/lib/services/desktopOcrService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/** The desktop helper posts what it read on one item, or why it could not (§5d). */
export async function POST(request: Request) {
    try {
        requireDesktop(request);
        recordDesktopResult(desktopResultSchema.parse(await request.json()));

        return NextResponse.json({ ok: true });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
