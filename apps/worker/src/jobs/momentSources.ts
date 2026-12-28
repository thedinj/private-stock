import * as path from "node:path";

import { assertSafeRelativePath } from "@private-stock/core";
import { loadConfig } from "@private-stock/core/server";
import { artifactRepo } from "@private-stock/db";

import type { EmbedSource } from "../embed/protocol.js";

/**
 * What the model stages that read every moment are given (§5e): a video's sprite tiles, or a
 * photograph's cover. Never the original.
 */

/** Sprite sheets are a 10×10 grid, padded when a video has fewer than 100 tiles (§9). */
const GRID = 10;

export const absolute = (relPath: string): string =>
    path.resolve(loadConfig().dataDir, assertSafeRelativePath(relPath));

/** The moments of a video: every tile of every sheet, at the time each was sampled. */
const videoSources = (mediaId: string): EmbedSource[] =>
    artifactRepo
        .listForMedia(mediaId, ["sprite"])
        .filter((sheet) => sheet.width && sheet.height && sheet.tileCount && sheet.intervalMs)
        .sort((a, b) => a.ordinal - b.ordinal)
        .map((sheet) => {
            const width = sheet.width!;
            const height = sheet.height!;
            const tileWidth = width / GRID;
            const tileHeight = height / GRID;

            return {
                absolutePath: absolute(sheet.relPath),
                width,
                height,
                moments: Array.from({ length: sheet.tileCount! }, (_, index) => ({
                    rect: {
                        x: (index % GRID) * tileWidth,
                        y: Math.floor(index / GRID) * tileHeight,
                        width: tileWidth,
                        height: tileHeight,
                    },
                    atMs: (sheet.ordinal * GRID * GRID + index) * sheet.intervalMs!,
                })),
            };
        });

/** A photograph is one moment: its generated cover, the whole of it. */
const imageSources = (mediaId: string): EmbedSource[] => {
    const cover = artifactRepo.findOne(mediaId, "cover", 0);

    if (!cover?.width || !cover.height) {
        return [];
    }

    return [
        {
            absolutePath: absolute(cover.relPath),
            width: cover.width,
            height: cover.height,
            moments: [
                { rect: { x: 0, y: 0, width: cover.width, height: cover.height }, atMs: null },
            ],
        },
    ];
};

/** An item's moments, a picture at a time; none if its sprites or cover were never made. */
export const momentSources = (mediaId: string, kind: string): EmbedSource[] =>
    kind === "video" ? videoSources(mediaId) : imageSources(mediaId);
