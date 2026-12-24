import { copyFile, mkdir, readFile, readdir, rm } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import {
    FACE_FRAME_DIR,
    FACE_SEARCH_PERFORMERS,
    FACE_SEARCH_RESULTS,
    SAME_PERSON_IN_ITEM,
    decodeVectorFile,
    faceFrameRelPath,
    faceUploadRelPath,
    findStage,
    nearestFaces,
    nearestPerformers,
    normaliseVector,
    type StoredFaceSearch,
} from "@private-stock/core";
import { loadConfig } from "@private-stock/core/server";
import { faceSearchRepo, mediaRepo } from "@private-stock/db";

import { facesInChild } from "../embed/embedder.js";
import { extractFrame, imageDimensions } from "../media/frames.js";
import { resolveSource } from "../media/sourcePath.js";
import type { JobRow } from "../queue.js";
import { threadsPerJob } from "../throttle.js";
import { libraryFaces } from "./faceAnchors.js";
import { FACE_DETECTOR, FACE_RECOGNISER, dataFile, unitFace } from "./faceVectorFiles.js";

/**
 * The `faceSearch` job: who is this? (§5f "Who is this?")
 *
 * The frame somebody had on screen, read from the original at that moment — not the nearest sprite
 * tile, which is seldom the same frame and shows a face at a fifth of the size. A photograph is
 * read whole from its original, not from the 640 px cover the stage read it from, so a face too
 * small for the cover can still be asked about. Every face on it is
 * found and recognised with the `faces` stage's own models and code, and each is compared with
 * every face the library has stored, which the references run already holds in memory. Every face
 * on the frame is searched for at once, so choosing between them afterwards costs nothing.
 *
 * Requested work only, and so never held back by the model affinity (`embed/affinity.ts`). The
 * price is the face models' load when the child holds the other family or none — seconds, and
 * accepted: this is asked now and then, by somebody who wants that frame and no other.
 */

/** As wide as a capture keeps a frame (§13): the source's own pixels, up to a point. */
const FRAME_WIDTH = 2560;

/**
 * Kept per face on the frame, beyond the hundred shown: some may be in libraries the person
 * asking cannot see, which the web process leaves out.
 */
const KEPT_PER_FACE = Math.round(FACE_SEARCH_RESULTS * 1.5);

/** As wide as the frame is kept for a face added from it: a face on it is still worth a crop. */
const KEPT_FRAME_WIDTH = 1600;

/**
 * The frame and its faces' vectors, kept for as long as the search is, so that naming a face the
 * item does not have can add it (§5f "A face the scan missed"). Returns the kept frame's size.
 */
const keepFrame = async (
    searchId: string,
    framePath: string,
    vectorsPath: string
): Promise<{ width: number; height: number } | null> => {
    const kept = dataFile(faceFrameRelPath(searchId, "webp"));

    await mkdir(path.dirname(kept), { recursive: true });
    await extractFrame(framePath, kept, { width: KEPT_FRAME_WIDTH, quality: 85 });
    await copyFile(vectorsPath, dataFile(faceFrameRelPath(searchId, "vec")));

    const { width, height } = await imageDimensions(kept);

    return width && height ? { width, height } : null;
};

/** Kept frames whose search has gone: it was a day old, or its item was deleted. */
const sweepFrames = async (): Promise<void> => {
    const dir = dataFile(FACE_FRAME_DIR);

    for (const name of await readdir(dir).catch(() => [] as string[])) {
        if (!faceSearchRepo.exists(path.parse(name).name)) {
            await rm(path.join(dir, name), { force: true });
        }
    }
};

const round = (score: number): number => Math.round(score * 1000) / 1000;

/**
 * The performers whose references are most like a face, best first: the closest few of each room
 * (§21). A search is read in one room, and the other's must not use up its places.
 */
const likeliestPerformers = (
    query: Float32Array,
    rooms: Awaited<ReturnType<typeof libraryFaces>>["rooms"]
): { tagId: string; score: number }[] =>
    [...rooms.values()]
        .flatMap((anchors) => nearestPerformers(query, anchors.values(), FACE_SEARCH_PERFORMERS))
        .sort((a, b) => b.score - a.score)
        .map((match) => ({ ...match, score: round(match.score) }));

/**
 * One search's frame, read and searched for: the moment `atMs` of a video, or a picture whole when
 * `atMs` is null — a photograph of the library's, or one uploaded (§14k "Utilities"), which has no
 * `mediaId` and so no item of its own to find itself in or leave out. Exported for its
 * integration test.
 */
export const searchFrame = async (
    absolutePath: string,
    search: { id: string; mediaId: string | null; atMs: number | null }
): Promise<StoredFaceSearch> => {
    // Wanted once, here, and not kept: outside the data directory, where no sweep must know them.
    const framePath = path.join(os.tmpdir(), `private-stock-face-search-${search.id}.webp`);
    const vectorsPath = path.join(os.tmpdir(), `private-stock-face-search-${search.id}.vec`);

    try {
        await extractFrame(absolutePath, framePath, {
            // A photograph has no moment to seek to.
            ...(search.atMs !== null ? { atMs: search.atMs } : {}),
            width: FRAME_WIDTH,
            quality: 95,
        });

        const { width, height } = await imageDimensions(framePath);

        if (!width || !height) {
            throw new Error(
                search.atMs === null
                    ? "The picture could not be read"
                    : "There is no frame at that moment"
            );
        }

        const result = await facesInChild({
            detector: FACE_DETECTOR,
            recogniser: FACE_RECOGNISER,
            stageVersion: findStage("faces")!.version,
            threads: threadsPerJob(),
            sources: [
                {
                    absolutePath: framePath,
                    width,
                    height,
                    regions: [{ rect: { x: 0, y: 0, width, height }, atMs: search.atMs }],
                },
            ],
            outPath: vectorsPath,
        });

        if (result.faces.length === 0) {
            return [];
        }

        const vectors = decodeVectorFile(new Uint8Array(await readFile(vectorsPath))).vectors;
        const { faces: library, rooms } = await libraryFaces();
        const own = search.mediaId !== null ? library.get(search.mediaId) : undefined;
        // An uploaded picture's faces have no item to be added to.
        const frame =
            search.mediaId !== null ? await keepFrame(search.id, framePath, vectorsPath) : null;

        return (
            result.faces
                .map((face) => {
                    const query = unitFace(vectors[face.vectorIndex]!.vector);
                    // Which of the item's own stored faces this is, so naming it confirms that
                    // person there too. The faces of one video share its light and grain, so the
                    // within-an-item line is the one to hold it to.
                    const [self] =
                        own && search.mediaId !== null
                            ? nearestFaces(query, new Map([[search.mediaId, own]]), { count: 1 })
                            : [];

                    return {
                        x: face.x,
                        y: face.y,
                        w: face.w,
                        h: face.h,
                        self:
                            self && self.score >= SAME_PERSON_IN_ITEM
                                ? { vectorIndex: self.vectorIndex, score: round(self.score) }
                                : null,
                        // Who it most likely is, asked of each performer's reference directly.
                        performers: likeliestPerformers(query, rooms),
                        matches: nearestFaces(query, library, {
                            count: KEPT_PER_FACE,
                            exclude: search.mediaId ?? undefined,
                        }).map((match) => ({ ...match, score: round(match.score) })),
                        ...(frame
                            ? {
                                  kept: {
                                      vectorIndex: face.vectorIndex,
                                      eyes: face.eyes,
                                      score: face.score,
                                      ...frame,
                                  },
                              }
                            : {}),
                    };
                })
                // Left to right, so the numbers on the frame read in order.
                .sort((a, b) => a.x - b.x)
        );
    } finally {
        await rm(framePath, { force: true });
        await rm(vectorsPath, { force: true });
    }
};

/**
 * Where else a person is seen (§5f "New people", "Elsewhere"): searched from their faces already
 * stored — every item's vectors are in memory — rather than a frame read from an original, so it
 * answers in well under a second. The faces' average is the question: a person is better asked
 * about by all of their faces than by any one. Their own items are left out. One "face" in the
 * result, with no box: the person, not a face on a frame. Exported for its test.
 */
export const searchFromFaces = async (
    fromFaces: readonly { mediaId: string; vectorIndex: number }[]
): Promise<StoredFaceSearch> => {
    const { faces: library, rooms } = await libraryFaces();
    const vectors = fromFaces.flatMap((face) => {
        const stored = library.get(face.mediaId)?.[face.vectorIndex];

        return stored ? [unitFace(stored)] : [];
    });

    if (vectors.length === 0) {
        throw new Error("Their faces have been read again since. Open them again from the list.");
    }

    const sum = new Float32Array(vectors[0]!.length);

    for (const vector of vectors) {
        for (let i = 0; i < sum.length; i += 1) sum[i] += vector[i]!;
    }

    const query = normaliseVector(sum);
    const own = new Set(fromFaces.map((face) => face.mediaId));

    return [
        {
            x: 0,
            y: 0,
            w: 0,
            h: 0,
            self: null,
            performers: likeliestPerformers(query, rooms),
            matches: nearestFaces(query, library, { count: KEPT_PER_FACE + own.size })
                .filter((match) => !own.has(match.mediaId))
                .slice(0, KEPT_PER_FACE)
                .map((match) => ({ ...match, score: round(match.score) })),
        },
    ];
};

/** The stored faces a search was asked from, or null for a frame's. */
const fromFacesOf = (json: string | null): { mediaId: string; vectorIndex: number }[] | null => {
    if (!json) return null;

    const parsed = JSON.parse(json) as unknown;

    return Array.isArray(parsed)
        ? parsed.filter(
              (face): face is { mediaId: string; vectorIndex: number } =>
                  typeof face?.mediaId === "string" && Number.isInteger(face?.vectorIndex)
          )
        : null;
};

/**
 * Every uploaded picture's search waiting (§14k "Utilities"), one job with no item. The picture is
 * deleted once read, whatever came of it: it was sent for this question and no other, and the
 * person asking still has it. One the worker stopped part-way through is read again next time.
 */
const runUploads = async (signal: AbortSignal): Promise<void> => {
    faceSearchRepo.resumeInterrupted(null);

    for (let row = faceSearchRepo.nextPending(null); row; row = faceSearchRepo.nextPending(null)) {
        if (!faceSearchRepo.markRunning(row.id)) {
            continue;
        }

        const picture = path.resolve(loadConfig().dataDir, faceUploadRelPath(row.id));

        try {
            faceSearchRepo.complete(
                row.id,
                JSON.stringify(
                    await searchFrame(picture, { id: row.id, mediaId: null, atMs: null })
                )
            );
        } catch (error) {
            if (signal.aborted) {
                throw error;
            }

            faceSearchRepo.fail(row.id, error instanceof Error ? error.message : String(error));
        }

        await rm(picture, { force: true });
    }
};

export const runFaceSearch = async (job: JobRow, signal: AbortSignal): Promise<void> => {
    if (!job.mediaId && !job.fileId) {
        await runUploads(signal);

        return;
    }

    if (!job.mediaId || !job.fileId) {
        throw new Error("faceSearch job requires both mediaId and fileId");
    }

    faceSearchRepo.resumeInterrupted(job.mediaId);
    await sweepFrames();

    const source = resolveSource(job.fileId);
    // A photograph's searches are of the whole picture; the moment stored for them means nothing.
    const photograph = mediaRepo.findBasic(job.mediaId)?.kind === "image";

    for (
        let row = faceSearchRepo.nextPending(job.mediaId);
        row;
        row = faceSearchRepo.nextPending(job.mediaId)
    ) {
        if (!faceSearchRepo.markRunning(row.id)) {
            continue;
        }

        const fromFaces = fromFacesOf(row.fromFacesJson);

        if (fromFaces) {
            // From faces already stored: nothing to read from the file.
            try {
                faceSearchRepo.complete(row.id, JSON.stringify(await searchFromFaces(fromFaces)));
            } catch (error) {
                if (signal.aborted) throw error;

                faceSearchRepo.fail(row.id, error instanceof Error ? error.message : String(error));
            }

            continue;
        }

        if (!source) {
            faceSearchRepo.fail(row.id, "The file is no longer in the library");
            continue;
        }

        try {
            faceSearchRepo.complete(
                row.id,
                JSON.stringify(
                    await searchFrame(source.absolutePath, {
                        ...row,
                        atMs: photograph ? null : row.atMs,
                    })
                )
            );
        } catch (error) {
            // A cancelled job is stopping, not failing; the next one takes the search back.
            if (signal.aborted) {
                throw error;
            }

            faceSearchRepo.fail(row.id, error instanceof Error ? error.message : String(error));
        }
    }
};
