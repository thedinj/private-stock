import { NextResponse } from "next/server";

import { setCollectionBookmarkSchema } from "@private-stock/core";

import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import {
    clearPlaylistBookmark,
    getPlaylistBookmark,
    setPlaylistBookmark,
} from "@/lib/services/playlistService";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * The requesting account's bookmark in a playlist (§14c "A bookmark"), with the page that holds
 * it now. Its own route, like the pin: a bookmark is any viewer's own, where editing the playlist is
 * its owner's.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { id } = await context.params;

        return NextResponse.json({ bookmark: getPlaylistBookmark(id, auth) });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}

/** Bookmark an item of the playlist, moving the bookmark if there was one. */
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { id } = await context.params;
        const { mediaId } = setCollectionBookmarkSchema.parse(await request.json());

        return NextResponse.json({ bookmark: setPlaylistBookmark(id, mediaId, auth) });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const auth = await requireAuth(request);
        const { id } = await context.params;

        clearPlaylistBookmark(id, auth);

        return NextResponse.json({ bookmark: null });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
