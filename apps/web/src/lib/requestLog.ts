import * as diagnostics from "node:diagnostics_channel";
import { readFileSync } from "node:fs";
import { monitorEventLoopDelay, PerformanceObserver } from "node:perf_hooks";

import { enableSqlTally, takeSqlTally, writeDiagnostic } from "@private-stock/db";

/**
 * Request timing and event-loop lag, for diagnosing a slow NAS (§20).
 *
 * This exists because a HAR could prove what the slowness was *not* — not SQL, which benches
 * at fractions of a millisecond at real library size, and not the framework, which serves a
 * route in single-digit milliseconds — without being able to say what it was. The server kept
 * no record of how long it took to answer anything, so a request that took seven seconds and
 * a request that waited seven seconds for a CPU looked identical from outside.
 *
 * Two measurements, because one alone is ambiguous:
 *
 * - **Request duration** says a response was slow.
 * - **Event-loop delay** says why. Node serves requests on one thread, and `better-sqlite3` is
 *   synchronous, so a busy worker sharing the container shows up here as lag rather than as
 *   time attributable to any particular handler. Lag in the hundreds of milliseconds means the
 *   process is not being given a CPU; near zero with slow requests means the work is genuinely
 *   in the handler.
 *
 * Hooked through `diagnostics_channel` rather than a wrapper every route has to remember to
 * call. Route handlers deliberately have no shared entry point — the `dynamic`/`revalidate`
 * block is pasted literally into each one precisely because Next ignores a re-export — so
 * anything opt-in would be measuring only the routes somebody remembered.
 *
 * **Off unless asked for**, following `PRIVATE_STOCK_SQL_LOG` and for the same reason: on
 * Windows a console `process.stdout` is synchronous, and a terminal that stops draining blocks
 * the event loop of the process writing to it. A diagnostic for a stalled server must not be
 * able to stall one.
 *
 * Loaded only from the Node branch of `instrumentation.ts`, never imported directly: see there.
 */

/** Nanoseconds to milliseconds, one decimal. */
const ms = (nanoseconds: number): number => Math.round(nanoseconds / 1e5) / 10;

const mb = (bytes: number): string => (bytes / 1048576).toFixed(0);

/**
 * How much of the process is in swap, from `/proc` -- a page of it is a stall on the only thread
 * the next time it is touched (§20). Null off Linux, where there is no such file.
 */
const swappedBytes = (): number | null => {
    try {
        const kb = /^VmSwap:\s+(\d+) kB/m.exec(readFileSync("/proc/self/status", "utf8"));

        return kb ? Number(kb[1]) * 1024 : null;
    } catch {
        return null;
    }
};

/**
 * Where the process's memory is: what the heap holds, what sits outside it (look vectors, Buffers),
 * and how much the kernel has swapped out. Beside the loop's lateness, so a freeze with no CPU and
 * no SQL can be read against a swap that grew (2026-12-02).
 */
const memoryNow = (): string => {
    const { rss, heapUsed, external, arrayBuffers } = process.memoryUsage();
    const swap = swappedBytes();

    return (
        `rss ${mb(rss)} MB, heap ${mb(heapUsed)}, external ${mb(external)} ` +
        `(buffers ${mb(arrayBuffers)})` +
        (swap === null ? "" : `, swap ${mb(swap)}`)
    );
};

const flagged = (name: string): boolean => {
    const value = process.env[name];

    return value === "1" || value === "true";
};

/**
 * Only requests at least this slow are logged, so an idle server stays quiet and a busy one
 * does not spend its scarce CPU on describing itself. Everything on the NAS was over a second,
 * so the default is well below the signal being looked for.
 */
const slowRequestMs = Number(process.env.PRIVATE_STOCK_REQUEST_LOG_MS ?? 250);

/**
 * A signed media URL carries its credential in `?t=` (§12d), and a slow request is exactly the
 * kind this logs — a stream seeking on a busy NAS. A log line is not somewhere a day's access
 * to an item should end up, so the value is dropped and the parameter's presence kept.
 */
const redactToken = (url: string): string => url.replace(/([?&]t=)[^&#]*/g, "$1redacted");

/** How often the lag summary is printed, and the window each summary covers. */
const LAG_INTERVAL_MS = 30_000;

/** A request's address with ids and query taken out, so sixty covers fold into one entry. */
const routeOf = (method: string, url: string): string =>
    `${method} ${url
        .split("?")[0]
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id")
        .slice(0, 60)}`;

/** How often the stall detector looks, and how late a look must be to count as a stall. */
const STALL_TICK_MS = 100;
const stallMs = Number(process.env.PRIVATE_STOCK_STALL_MS ?? 250);

interface InFlight {
    route: string;
    begin: bigint;
}

/** Open requests, and the ones that finished in the last few seconds. */
interface Requests {
    open: Map<object, InFlight>;
    finished: Array<InFlight & { end: bigint }>;
}

/** How long a finished request is kept for the stall log: longer than any stall it could name. */
const FINISHED_KEPT_NS = 30_000_000_000n;

/**
 * What the thread was doing while it was not answering (§20).
 *
 * `[loop]` says *that* the event loop stalled and how badly, once every thirty seconds; it cannot
 * say what did it. The first cold home page measured after the reader threads went in froze the
 * web process for 4.7 s with no `[sql]` line at all: no single statement was slow, sixty of them
 * were. So this ticks ten times a second, and a tick that arrives later than
 * `PRIVATE_STOCK_STALL_MS` (250 by default) prints, for the window it was late:
 *
 * - **sql**: every timed statement on this thread, summed, and the costliest three by total
 *   (`takeSqlTally`). Needs `PRIVATE_STOCK_SQL_SLOW_MS`, which is what times them.
 * - **cpu**: user + system time the process used. Close to the window means the thread was
 *   computing; far below it means it was waiting inside a synchronous call -- on this NAS, a
 *   SQLite page read from a busy disk.
 * - **gc**: collection pauses in the window.
 * - **in flight**: the requests open at any point in the window, folded by route, oldest first --
 *   including those that finished inside it, since a handler that blocked the thread usually
 *   answers in the same turn that ends the stall, before this timer runs. Whatever caused the
 *   stall is among them, and the rest are what it cost.
 */
const startStallLog = (requests: Requests): void => {
    enableSqlTally();

    let gcMs = 0;
    const gc = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) gcMs += entry.duration;
    });
    gc.observe({ entryTypes: ["gc"] });

    let last = performance.now();
    let cpu = process.cpuUsage();

    const timer = setInterval(() => {
        const now = performance.now();
        const windowMs = now - last;
        const late = windowMs - STALL_TICK_MS;
        last = now;

        const sql = takeSqlTally();
        const used = process.cpuUsage(cpu);
        cpu = process.cpuUsage();
        const collected = gcMs;
        gcMs = 0;

        if (late < stallMs) return;

        const nowNs = process.hrtime.bigint();
        const windowStart = nowNs - BigInt(Math.round(windowMs * 1e6));
        const routes = new Map<string, { count: number; oldestMs: number }>();
        const overlapping = [
            ...requests.open.values(),
            ...requests.finished.filter((entry) => entry.end >= windowStart),
        ];

        for (const entry of overlapping) {
            const ageMs = Number(nowNs - entry.begin) / 1e6;
            const seen = routes.get(entry.route);

            if (seen) {
                seen.count += 1;
                seen.oldestMs = Math.max(seen.oldestMs, ageMs);
            } else {
                routes.set(entry.route, { count: 1, oldestMs: ageMs });
            }
        }

        const open = [...routes]
            .sort((a, b) => b[1].oldestMs - a[1].oldestMs)
            .slice(0, 6)
            .map(
                ([route, { count, oldestMs }]) =>
                    `${count > 1 ? `${count}x ` : ""}${route} (${(oldestMs / 1000).toFixed(1)}s)`
            );

        const top = sql.top
            .map((entry) => `${entry.count}x ${entry.ms.toFixed(0)}ms ${entry.sql}`)
            .join(" | ");

        writeDiagnostic(
            `[stall] ${late.toFixed(0)}ms -- ` +
                `sql ${sql.count} stmts ${sql.ms.toFixed(0)}ms, ` +
                `cpu ${((used.user + used.system) / 1000).toFixed(0)}ms of ${windowMs.toFixed(0)}, ` +
                `gc ${collected.toFixed(0)}ms; ` +
                `in flight ${overlapping.length}: ${open.join(", ") || "none"}` +
                (top ? ` ;; top sql: ${top}` : "")
        );
    }, STALL_TICK_MS);

    timer.unref();
};

export const startRequestLog = (): void => {
    if (!flagged("PRIVATE_STOCK_REQUEST_LOG")) {
        return;
    }

    /*
     * A Map rather than a WeakMap, because the stall log has to list what is open. A response
     * the client abandons leaves on its `close`; anything that somehow sees neither is swept
     * after ten minutes once the map is large, so it cannot grow without bound.
     */
    const requests: Requests = { open: new Map(), finished: [] };
    const inFlight = requests.open;

    diagnostics.subscribe("http.server.request.start", (message) => {
        const { request, response } = message as {
            request: { method?: string; url?: string };
            response: { once: (event: "close", listener: () => void) => unknown };
        };
        const begin = process.hrtime.bigint();
        const entry = { route: routeOf(request.method ?? "?", request.url ?? "?"), begin };

        inFlight.set(request, entry);

        /*
         * A response the client walked away from -- a player's range request cut off by a seek,
         * a viewer closed mid-stream -- closes without ever finishing. Kept, it sat in every stall
         * line as a stream "in flight" for the rest of the process's life: 86 of them an hour in
         * (2026-11-28), hiding whichever stream had really just begun.
         */
        response.once("close", () => {
            if (inFlight.get(request) !== entry) return;

            inFlight.delete(request);
            requests.finished.push({ ...entry, end: process.hrtime.bigint() });
        });

        if (inFlight.size > 500) {
            for (const [key, entry] of inFlight) {
                if (Number(begin - entry.begin) / 1e6 > 600_000) inFlight.delete(key);
            }
        }
    });

    diagnostics.subscribe("http.server.response.finish", (message) => {
        const { request, response } = message as {
            request: { method?: string; url?: string };
            response: { statusCode?: number };
        };

        const entry = inFlight.get(request);

        if (entry === undefined) {
            return;
        }

        inFlight.delete(request);
        const end = process.hrtime.bigint();
        const elapsed = Number(end - entry.begin) / 1e6;

        requests.finished.push({ ...entry, end });

        while (
            requests.finished.length > 0 &&
            (requests.finished.length > 1000 || end - requests.finished[0].end > FINISHED_KEPT_NS)
        ) {
            requests.finished.shift();
        }

        if (elapsed >= slowRequestMs) {
            writeDiagnostic(
                `[slow] ${String(elapsed.toFixed(0)).padStart(6)}ms ` +
                    `${response.statusCode ?? "?"} ${request.method ?? "?"} ${redactToken(request.url ?? "?")}`
            );
        }
    });

    startStallLog(requests);

    /*
     * `resolution` is the sampling interval, not the precision of the answer: the histogram is
     * fed every 20ms and records how late each sample was. Anything finer costs a timer wakeup
     * on a box that is already short of CPU, which would be the measurement changing the thing
     * it measures.
     *
     * Read it in the container, not on the Windows dev box. Windows timers are coarse enough
     * that an idle server here reports a mean around 30ms, which is the platform's clock rather
     * than a stalled loop. On Linux an unloaded process sits near zero, and that is the baseline
     * the numbers below are worth comparing against.
     */
    const histogram = monitorEventLoopDelay({ resolution: 20 });
    histogram.enable();

    const timer = setInterval(() => {
        // `max` is the one that matters: a single 7-second stall is invisible in a mean taken
        // over thirty seconds, and a single 7-second stall is exactly what was being chased.
        writeDiagnostic(
            `[loop] over ${LAG_INTERVAL_MS / 1000}s — ` +
                `mean ${ms(histogram.mean)}ms, p99 ${ms(histogram.percentile(99))}ms, ` +
                `max ${ms(histogram.max)}ms; ${memoryNow()}`
        );
        histogram.reset();
    }, LAG_INTERVAL_MS);

    // Nothing here should keep the process alive on its own.
    timer.unref();
};
