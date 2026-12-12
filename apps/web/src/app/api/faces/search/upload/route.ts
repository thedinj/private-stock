import { NextResponse } from "next/server";

import { FACE_UPLOAD_MAX_BYTES } from "@private-stock/core";

import { readCappedBytes } from "@/lib/auth/requestGuards";
import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import { startUploadedFaceSearch } from "@/lib/services/faceSearchService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * Who is in this picture? (§14k "Utilities"): search the library's faces from an uploaded JPEG,
 * sent as the body itself. Authenticated before a byte is read, and read no further than the cap.
 */
export async function POST(request: Request) {
    try {
        const auth = await requireAuth(request);
        const bytes = await readCappedBytes(request, FACE_UPLOAD_MAX_BYTES);

        return NextResponse.json(await startUploadedFaceSearch(bytes, auth));
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
