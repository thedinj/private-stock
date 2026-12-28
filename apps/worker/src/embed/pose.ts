import type { InferenceSession } from "onnxruntime-node";

import {
    POSE_GRID,
    POSE_SIDE,
    decodeBodies,
    emptyPoseInput,
    encodePoseFile,
    isFlat,
    writePoseInput,
    type PoseFile,
} from "@private-stock/core";
import { openModel } from "@private-stock/core/server";

import { decodePicture, writeInPlace } from "./pictures.js";
import type { PoseRequest, PoseResult } from "./protocol.js";

/**
 * The pose half of the model child (§5e "Same pose"): every body in an item's moments, written as
 * its poses file. Sprite tiles go four to a run, a photograph has the model's square to itself.
 */

let session: { model: string; threads: number; handle: InferenceSession } | null = null;

const sessionFor = async ({ model, threads }: PoseRequest): Promise<InferenceSession> => {
    if (session?.model === model && session.threads === threads) {
        return session.handle;
    }

    // As the other families: a changed thread cap is a new session, and this process ends rather
    // than releasing, so no arena.
    await session?.handle.release();
    session = {
        model,
        threads,
        handle: await openModel(model, { threads, arena: false, optimization: "basic" }),
    };

    return session.handle;
};

export const poseRequest = async (request: PoseRequest): Promise<PoseResult> => {
    const ort = await import("onnxruntime-node");
    const model = await sessionFor(request);
    const bodies: PoseFile["bodies"] = [];
    let moments = 0;
    let aspect = 1;

    for (const source of request.sources) {
        const rgb = await decodePicture(source);
        const shown = source.moments.filter(({ rect }) => !isFlat(rgb, source.width, rect));
        const grid = source.moments.length > 1 ? POSE_GRID : 1;

        moments += source.moments.length;

        // Every picture of an item is one shape: its tiles are cut from one film.
        const [first] = source.moments;

        if (first) aspect = first.rect.width / first.rect.height;

        for (let start = 0; start < shown.length; start += grid * grid) {
            const batch = shown.slice(start, start + grid * grid);
            const input = emptyPoseInput();

            batch.forEach(({ rect }, cell) =>
                writePoseInput(rgb, source.width, rect, cell, grid, input)
            );

            const outputs = await model.run({
                [model.inputNames[0]]: new ort.Tensor("float32", input, [
                    1,
                    3,
                    POSE_SIDE,
                    POSE_SIDE,
                ]),
            });
            const [boxes, joints] = model.outputNames.map(
                (name) => outputs[name].data as Float32Array
            );

            decodeBodies(
                boxes,
                joints,
                batch.map(({ rect }) => rect),
                grid
            ).forEach((found, cell) =>
                bodies.push(...found.map((own) => ({ atMs: batch[cell].atMs, joints: own })))
            );
        }
    }

    if (bodies.length > 0) {
        await writeInPlace(
            request.outPath,
            encodePoseFile({ stageVersion: request.stageVersion, aspect, bodies })
        );
    }

    return { moments, bodies: bodies.length };
};
