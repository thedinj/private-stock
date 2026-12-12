import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import * as path from "node:path";
import { createInterface, type Interface } from "node:readline";

import type { TextBox } from "@private-stock/core";

import { HELPER_DIR } from "./config.js";

/**
 * The GPU reader, as a long-lived Python child (`ocr/server.py`).
 *
 * Long-lived because loading the models costs seconds and a frame costs a third of one. One request
 * at a time, one JSON line each way: the helper reads one item at a time, so nothing would gain
 * from more.
 */

export interface EngineLine {
    text: string;
    confidence: number;
    box: TextBox;
}

export interface Engine {
    /** The reader and its models, recorded with every outcome. */
    name: string;
    read: (paths: string[]) => Promise<EngineLine[][]>;
    close: () => void;
}

const READY_TIMEOUT_MS = 10 * 60_000; // the first start downloads the models
const READ_TIMEOUT_MS = 5 * 60_000;

export const startEngine = async (log: (line: string) => void): Promise<Engine> => {
    const child: ChildProcessWithoutNullStreams = spawn(
        "uv",
        ["run", "--project", path.join(HELPER_DIR, "ocr"), "python", "-u", "server.py"],
        { cwd: path.join(HELPER_DIR, "ocr"), windowsHide: true }
    );
    const lines: Interface = createInterface({ input: child.stdout });
    const waiting: Array<(line: string | null) => void> = [];
    const queued: string[] = [];

    lines.on("line", (line) => {
        const next = waiting.shift();
        if (next) next(line);
        else queued.push(line);
    });
    child.stderr.on("data", (chunk: Buffer) => {
        for (const line of chunk.toString().split(/\r?\n/)) {
            if (line.trim()) log(`reader: ${line.trim()}`);
        }
    });
    child.on("exit", () => {
        for (const next of waiting.splice(0)) next(null);
    });

    const nextLine = (timeoutMs: number): Promise<string> =>
        new Promise((resolve, reject) => {
            const queuedLine = queued.shift();
            if (queuedLine !== undefined) {
                resolve(queuedLine);
                return;
            }

            const timer = setTimeout(
                () => reject(new Error("the reader did not answer")),
                timeoutMs
            );
            waiting.push((line) => {
                clearTimeout(timer);
                if (line === null) reject(new Error("the reader exited"));
                else resolve(line);
            });
        });

    const ready = JSON.parse(await nextLine(READY_TIMEOUT_MS)) as {
        ready?: boolean;
        engine?: string;
        error?: string;
    };

    if (!ready.ready || !ready.engine) {
        child.kill();
        throw new Error(`The reader would not start: ${ready.error ?? "no reason given"}`);
    }

    return {
        name: ready.engine,
        read: async (paths) => {
            if (paths.length === 0) return [];
            child.stdin.write(`${JSON.stringify({ paths })}\n`);
            const answer = JSON.parse(await nextLine(READ_TIMEOUT_MS)) as {
                results: EngineLine[][];
            };
            return answer.results;
        },
        close: () => {
            child.stdin.end();
            setTimeout(() => child.kill(), 5_000).unref();
        },
    };
};
