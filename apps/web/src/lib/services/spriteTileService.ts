import { readFile } from "node:fs/promises";

import sharp from "sharp";

import { NotFoundError, RateLimitError, type TileCrop } from "@private-stock/core";
import { artifactVersion } from "@private-stock/core/server";

import type { AuthContext } from "../auth/withAuth";
import { centreSquare } from "../spriteCrop";
import { resolveArtifact } from "./artService";
import { spriteTileAtIndex } from "./spriteThumb";

/**
 * One sprite tile, cut out of its sheet and served as a picture of its own (§5e).
 *
 * The browser used to be handed the whole sheet and a rectangle to show. A sheet is 2000 px
 * wide, so each tile that did so held ~9 MB of decoded bitmap -- ~28 MB for an upright video --
 * to paint a 112 px square, and a page of sixty matched moments was half a gigabyte of decodes.
 * Cut here, the square is a few KB and decodes as one.
 *
 * **No cache of its own.** The URL names the sheet's version and the tile, so it is the exact
 * bytes and the browser keeps it for a year. A second viewer asking for the same tile costs one
 * more cut, which is the sheet read the browser's request would have cost anyway.
 *
 * **One cut at a time.** Each runs on libuv's thread pool, the same four threads that `stat` and
 * read every cover the grid is asking for in the same moment; sixty at once would queue the
 * covers behind them. Measured on the NAS (2026-12-01): a sheet is a ~320 KB webp, 100 ms to
 * read cold (11 s at worst, behind a video) and ~60 ms to decode and cut -- and two cuts at once
 * took five times as long as two in turn, on its two cores. The line is bounded so that a script
 * cannot grow it without limit.
 *
 * **The next sheet is read while this one is cut.** Read inside the line, a look's sixty tiles
 * were sixty reads and sixty cuts end to end, the last arriving after up to 9 s; read ahead of it,
 * the cuts wait on the disk only when the disk is behind. At most `READS_AHEAD` are read ahead,
 * so a page of tiles is not sixty reads queued in front of a video's.
 *
 * **A tile nobody is waiting for is not cut.** A look typed again, or a page scrolled away, leaves
 * its tiles' requests behind in the line; each is asked as its turn comes, and goes if its
 * request has.
 */

const MAX_WAITING = 240;
const READS_AHEAD = 2;

type TileRect = NonNullable<ReturnType<typeof spriteTileAtIndex>>["rect"];

/**
 * Each crop's rectangle within the tile. A record over every `TileCrop`, so a shape added to the
 * schema is a compile error here until it says how it is cut.
 */
const CROPS: Record<TileCrop, (rect: TileRect) => TileRect> = {
    square: centreSquare,
    whole: (rect) => rect,
};

let tail: Promise<unknown> = Promise.resolve();
let waiting = 0;
let reading = 0;
const readTurns: (() => void)[] = [];

/** A sheet's bytes, at most `READS_AHEAD` at once; not read for a request that has gone. */
const readSheet = async (file: string, signal?: AbortSignal): Promise<Buffer> => {
    // A finished read hands its turn straight to the next in line, so none can slip in between.
    if (reading >= READS_AHEAD) {
        await new Promise<void>((resolve) => readTurns.push(resolve));
    } else {
        reading += 1;
    }

    try {
        signal?.throwIfAborted();

        return await readFile(file);
    } finally {
        const next = readTurns.shift();

        if (next) next();
        else reading -= 1;
    }
};

const inLine = <T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    if (waiting >= MAX_WAITING) {
        throw new RateLimitError("Too many pictures asked for at once. Try again in a moment.", 2);
    }

    waiting += 1;

    const run = tail
        .then(() => {
            signal?.throwIfAborted();

            return work();
        })
        .finally(() => {
            waiting -= 1;
        });

    // The next in line waits for this one to finish, not to succeed.
    tail = run.catch(() => undefined);

    return run;
};

export interface TileImage {
    bytes: Buffer;
    /** Whether the URL carried the version of the sheet the tile was cut from. */
    versioned: boolean;
}

/**
 * The tile at `index` across an item's sheets, cut to `crop`.
 *
 * Visibility, the path's safety and the sheet's existence are the art route's own checks
 * (`resolveArtifact`), asked of the sheet the tile is on.
 */
export const tileImage = async (
    mediaId: string,
    index: number,
    crop: TileCrop,
    requestedVersion: string | null,
    auth: AuthContext,
    signal?: AbortSignal
): Promise<TileImage> => {
    const tile = spriteTileAtIndex(mediaId, index);

    // The same answer as an item that cannot be seen: the sheet's absence says nothing more.
    if (!tile || tile.rect.height <= 0) {
        throw new NotFoundError("Artifact not found");
    }

    const sheet = await resolveArtifact(mediaId, `sprite-${tile.ordinal}`, null, auth);
    const area = CROPS[crop](tile.rect);
    // Inside the sheet, whatever the rounding: a tile's height is the sheet's tenth rounded, so
    // the last row of a 1125 px sheet would otherwise end at 1130, and `extract` refuses that.
    const left = Math.max(0, Math.round(area.x));
    const top = Math.max(0, Math.round(area.y));
    const width = Math.min(Math.round(area.width), area.sheetWidth - left);
    const height = Math.min(Math.round(area.height), area.sheetHeight - top);

    if (width <= 0 || height <= 0) {
        throw new NotFoundError("Artifact not found");
    }

    // Read here and handed over as bytes: given a path, libvips keeps the file open in its cache,
    // which holds a purged sheet's handle and, on Windows, stops it being deleted at all. Started
    // before joining the line, so it is read while the tiles ahead of it are cut.
    const sheetBytes = readSheet(sheet.absolutePath, signal);

    // Settled by the line if the request goes first, rather than left to reject unobserved.
    sheetBytes.catch(() => undefined);

    const bytes = await inLine(
        async () =>
            sharp(await sheetBytes)
                .extract({ left, top, width, height })
                .webp({ quality: 80 })
                .toBuffer(),
        signal
    );

    return {
        bytes,
        versioned: requestedVersion === artifactVersion(tile.relPath, tile.generatedAt),
    };
};
