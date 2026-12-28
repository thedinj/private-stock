import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import {
    EMBED_DIMS,
    encodeRepresentatives,
    quantize,
    quantizedSimilarity,
    type VectorFile,
} from "@private-stock/core";

import { rankLookInSteps, readyLookIndex } from "./lookIndex";

/**
 * The web process's index of representatives (§5e "Search runs in two passes"), kept current from the worker's
 * append-only log by reading only what was added -- including a record caught half written.
 */

const dir = mkdtempSync(path.join(tmpdir(), "ps-lookindex-"));
const log = path.join(dir, "reps.log");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

const record = (mediaId: string, count: number): Uint8Array => {
    const file: VectorFile = {
        model: "clip-b32-vision-uint8",
        stageVersion: 1,
        dims: EMBED_DIMS,
        vectors: Array.from({ length: count }, (_, i) => ({
            atMs: i * 1000,
            square: 0,
            vector: quantize(new Float32Array(EMBED_DIMS).fill(1 / Math.sqrt(EMBED_DIMS))),
        })),
        representatives: Array.from({ length: count }, (_, i) => i),
    };

    return encodeRepresentatives(mediaId, file);
};

const join = (...parts: Uint8Array[]): Uint8Array => {
    const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;

    for (const part of parts) {
        bytes.set(part, at);
        at += part.length;
    }

    return bytes;
};

describe("the look index", () => {
    const a = record("a", 2);
    const b = record("b", 1);
    const a2 = record("a", 3);

    it("reads a record caught half written once it is whole, and not before", async () => {
        writeFileSync(log, join(a, b.subarray(0, 100)));

        const first = await readyLookIndex(log);

        expect(first.entries.map((entry) => entry.mediaId)).toEqual(["a"]);

        const version = first.version;

        writeFileSync(log, join(a, b));

        const second = await readyLookIndex(log);

        expect(second.entries.map((entry) => entry.mediaId)).toEqual(["a", "b"]);
        expect(second.version).toBeGreaterThan(version);
    });

    it("lets an item's last record win, in its old place", async () => {
        writeFileSync(log, join(a, b, a2));

        const index = await readyLookIndex(log);

        expect(index.entries.map((entry) => entry.mediaId)).toEqual(["a", "b"]);
        expect(index.entries[0].scales).toHaveLength(3);
        expect(Array.from(index.entries[0].atMs)).toEqual([0, 1000, 2000]);
    });

    it("starts again from a log that was replaced by a shorter one", async () => {
        writeFileSync(log, b);

        expect((await readyLookIndex(log)).entries.map((entry) => entry.mediaId)).toEqual(["b"]);
    });

    it("is empty, not broken, before anything has been embedded", async () => {
        expect((await readyLookIndex(path.join(dir, "missing.log"))).entries).toEqual([]);
    });
});

describe("reading and ranking in turns", () => {
    /** A record whose moments point somewhere different for every item and moment. */
    const varied = (mediaId: string, seed: number, count: number): Uint8Array => {
        const vector = (i: number) => {
            const values = Float32Array.from(
                { length: EMBED_DIMS },
                (_, d) => Math.sin(seed * 7.3 + i * 1.9 + d * 0.37) + 0.1
            );
            const length = Math.hypot(...values);

            return quantize(values.map((value) => value / length));
        };
        const file: VectorFile = {
            model: "clip-b32-vision-uint8",
            stageVersion: 1,
            dims: EMBED_DIMS,
            vectors: Array.from({ length: count }, (_, i) => ({
                atMs: i * 1000,
                square: 0,
                vector: vector(i),
            })),
            representatives: Array.from({ length: count }, (_, i) => i),
        };

        return encodeRepresentatives(mediaId, file);
    };

    it("reads a log once, and answers from memory until it grows", async () => {
        const stepped = path.join(dir, "stepped.log");

        writeFileSync(
            stepped,
            join(...Array.from({ length: 30 }, (_, i) => varied(`m${i}`, i, 1 + (i % 4))))
        );

        const index = await readyLookIndex(stepped);

        expect(index.entries).toHaveLength(30);
        expect(await readyLookIndex(stepped)).toBe(index);
    });

    it("scores every item by its best moment, over more than one turn", async () => {
        const ranked = path.join(dir, "ranked.log");

        writeFileSync(
            ranked,
            join(...Array.from({ length: 2500 }, (_, i) => varied(`r${i}`, i, 1 + (i % 3))))
        );

        const { entries } = await readyLookIndex(ranked);
        const query = new Float32Array(EMBED_DIMS).fill(1 / Math.sqrt(EMBED_DIMS));
        const { order, scores, atMs } = await rankLookInSteps(entries, query);
        const best = entries.map(({ values, scales }) =>
            [...scales].map((scale, i) => quantizedSimilarity(query, values, scale, i * EMBED_DIMS))
        );

        expect([...scores]).toEqual(best.map((all) => Math.fround(Math.max(...all))));
        expect([...atMs]).toEqual(best.map((all) => all.indexOf(Math.max(...all)) * 1000));
        expect([...order].map((position) => scores[position])).toEqual(
            [...scores].sort((a, b) => b - a)
        );
    });
});
