/**
 * `pnpm audit:sweep` — opens every page of the audit library and measures what does not fit.
 *
 *     pnpm audit:sweep                     every page, at each width
 *     pnpm audit:sweep -- --only=review    only routes containing this
 *     pnpm audit:sweep -- --press          also press each control and measure what opens
 *     pnpm audit:sweep -- --shots          a screenshot of each page with something wrong
 *
 * Needs `pnpm audit:seed` run once and `pnpm audit:serve` up. What it reports:
 *
 *  - **page**: the page is wider than the screen, so it scrolls sideways, and the elements that do it
 *  - **spill**: content runs out of its own box, over whatever is beside it
 *  - **cut**: words cut off with no ellipsis to say so
 *  - **small**: something to press that is under 44px on a touch screen
 *
 * Nothing it presses can save: every request to the API that is not a read is refused here.
 */

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const AUDIT = path.join(ROOT, ".dev", "audit");
const BASE = process.env.AUDIT_BASE ?? "http://localhost:8842";
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const WIDTHS = [360, 412, 443, 820];
// Each holds a live-updates connection, and Chrome allows a site six: more leave pages waiting for one.
const TABS = 3;
/** Seconds for one run; whatever it does not reach is named in the notes, never dropped quietly. */
const BUDGET = 70;

const flag = (name) => process.argv.some((arg) => arg === `--${name}`);
const option = (name) =>
    process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

const account = JSON.parse(readFileSync(path.join(AUDIT, "account.json"), "utf8"));
const { tags, media } = account;

const ROUTES = [
    "/",
    "/?view=grid",
    `/?view=grid&tags=${tags.longWord}&minRating=4`,
    "/?view=grid&search=lake",
    "/?view=grid&kind=clip",
    "/?view=grid&kind=capture",
    `/media/${media.video}`,
    `/media/${media.longTitle}`,
    `/media/${media.photo}`,
    "/collections",
    `/playlists/${account.playlist}`,
    "/pours",
    "/clips",
    `/clips/${account.clip}`,
    "/reels",
    `/reels/${account.reel}`,
    "/tags",
    "/tags/performers",
    "/tags/sources",
    "/tags/keywords",
    "/tags/manage",
    ...Object.values(tags).map((id) => `/tags/${id}`),
    `/tags/${tags.longName}/organise`,
    "/insights",
    "/review/duplicates",
    "/review/names",
    "/review/same-person",
    "/review/faces",
    "/review/faces?tab=newPeople",
    `/review/faces?tab=newPeople&person=${account.newPerson}`,
    "/review/faces?tab=wouldTag",
    "/review/faces?tab=history",
    "/review/unreadable",
    "/review/clearing-out",
    "/review/trash",
    "/admin",
    "/admin/libraries",
    "/admin/processing",
    "/admin/household",
    "/admin/playback-check",
    "/account",
    "/utilities",
    "/showcase",
    "/tasting",
];
const NAMES = Object.fromEntries(Object.entries(tags).map(([name, id]) => [id, name]));
const nameOf = (route) =>
    route.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (id) => `<${NAMES[id] ?? "id"}>`);

const only = option("only");
const routes = ROUTES.filter((route) => !only || only.split(",").some((o) => route.includes(o)));
if (routes.length === 0) {
    console.error(
        `✗ No page matches --only=${only}. (Git Bash rewrites a leading "/": leave it off.)`
    );
    process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs in the page. Everything it finds, named by component and class rather than by position. */
const measure = () => {
    const doc = document.documentElement;
    const width = doc.clientWidth;
    const found = { page: null, spill: {}, cut: {}, small: {} };

    // The component that wrote the element, from React's own record of it (a development build
    // keeps one), then its class: together they say which file to open.
    const component = (el) => {
        const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
        const own = [];

        for (let fiber = el[key]; fiber && own.length < 2; fiber = fiber._debugOwner) {
            const type = fiber.type;
            const name =
                type?.displayName ?? type?.name ?? type?.render?.displayName ?? type?.render?.name;

            if (typeof type !== "string" && name && !/^@?mantine|^Link|^_|Provider$/i.test(name)) {
                // Mantine's own parts are "@mantine/core/Text"; ours have plain names.
                if (!name.includes("/") && own.at(-1) !== name) own.push(name);
            }
        }

        return own.reverse().join(" > ") || "page";
    };
    const nameEl = (el) => {
        const classes = [...el.classList];
        const ours = classes
            .map((c) => /module__\w+?__(\w+)$/.exec(c)?.[1] ?? /^[A-Z]\w+_(\w+?)__/.exec(c)?.[1])
            .find(Boolean);
        const mantine = classes.find((c) => /^mantine-[A-Z]\w+-\w+/.test(c));

        return `${component(el)} ${ours ? `.${ours}` : (mantine ?? el.tagName.toLowerCase())}`;
    };
    const words = (el) => (el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 50);
    const shown = (el, box) =>
        box.width > 1 && box.height > 1 && el.checkVisibility({ opacityProperty: true });
    const note = (list, el, by) => {
        const key = nameEl(el);
        const entry = (list[key] ??= { n: 0, by: 0, words: words(el) });

        entry.n += 1;
        entry.by = Math.max(entry.by, Math.round(by));
    };
    const clipped = (el) => {
        for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
            if (getComputedStyle(up).overflowX !== "visible") return true;
        }
        return false;
    };

    const over = doc.scrollWidth - width;

    if (over > 0) found.page = { by: over, from: {} };

    for (const el of document.body.querySelectorAll("*")) {
        const box = el.getBoundingClientRect();

        if (!shown(el, box) || el.closest("svg svg, nextjs-portal")) continue;

        const style = getComputedStyle(el);

        if (found.page && box.right + scrollX > width + 0.5 && !clipped(el)) {
            let up = el.parentElement;
            let fixed = false;
            for (let e = el; e; e = e.parentElement) {
                if (getComputedStyle(e).position === "fixed") fixed = true;
            }
            // The outermost to stick out of a parent that does not: the one at fault.
            if (!fixed && up && up.getBoundingClientRect().right + scrollX <= width + 0.5) {
                note(found.page.from, el, box.right + scrollX - width);
            }
        }

        // Drawn over the edge of their box on purpose: the menu's badge and the turning seal.
        if (/(module__\w+?__|_)(glyph|seal)(__|$|\s)/.test(el.getAttribute("class") ?? ""))
            continue;

        const out = el.scrollWidth - el.clientWidth;

        if (out > 1 && el.clientWidth > 0 && style.display !== "inline") {
            const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());

            // The row inside a strip that scrolls: longer than its box is the point of it.
            const scrolls = /auto|scroll/.test(getComputedStyle(el.parentElement).overflowX);

            if (style.overflowX === "visible" && !scrolls && !(el instanceof SVGElement)) {
                // Only the innermost: a child running out makes every box around it report.
                const inner = [...el.children].some(
                    (c) =>
                        c.scrollWidth - c.clientWidth > 1 &&
                        c.clientWidth > 0 &&
                        getComputedStyle(c).overflowX === "visible"
                );
                if (!inner) {
                    note(found.spill, el, out);
                    // Words past the edge of the screen from a box that is not.
                    const right = box.left + scrollX + el.scrollWidth;
                    if (found.page && right > width + 0.5 && !clipped(el)) {
                        note(found.page.from, el, right - width);
                    }
                }
            } else if (
                (style.overflowX === "hidden" || style.overflowX === "clip") &&
                text &&
                style.textOverflow !== "ellipsis" &&
                style.webkitLineClamp === "none"
            ) {
                note(found.cut, el, out);
            }
        }

        if (
            width < 700 &&
            el.matches("button, a[href], input, select, textarea, [role=button], [role=tab]") &&
            style.display !== "inline" &&
            style.pointerEvents !== "none"
        ) {
            const target = el.closest("label") ?? el;
            const size = target.getBoundingClientRect();
            // A pseudo-element grown past the box is how a small control is given a big target.
            const grown = ["::before", "::after"].some((side) => {
                const s = getComputedStyle(el, side);
                return (
                    s.content !== "none" &&
                    s.position === "absolute" &&
                    parseFloat(s.height) >= 43.5
                );
            });

            if (Math.min(size.width, size.height) < 43.5 && !grown) {
                note(found.small, el, 44 - Math.min(size.width, size.height));
            }
        }
    }

    found.height = doc.scrollHeight;
    found.errored = /Something went wrong|could not be loaded|Application error/i.test(
        document.body.innerText
    );

    return found;
};

/** Runs in the page: the controls worth pressing, one of each kind, marked so they can be found. */
const controls = () => {
    const seen = new Set();
    let n = 0;

    for (const el of document.querySelectorAll(
        "button, [role=button], [role=tab], [aria-haspopup]"
    )) {
        const label = (el.getAttribute("aria-label") || el.innerText || "").trim().slice(0, 40);
        const key = `${el.className}|${label.replace(/\d+/g, "#").slice(0, 12)}`;

        if (seen.has(key) || el.disabled || !el.checkVisibility() || el.closest("nextjs-portal")) {
            continue;
        }
        if (/sign out|log out|full ?screen|cast|download/i.test(label)) continue;

        seen.add(key);
        el.dataset.auditPress = String((n += 1));
        if (n >= 16) break;
    }

    return [...document.querySelectorAll("[data-audit-press]")].map((el) => [
        el.dataset.auditPress,
        (el.getAttribute("aria-label") || el.innerText || el.className).trim().slice(0, 40),
    ]);
};

// ── Chrome ──────────────────────────────────────────────────────────────────────────────────────

const profile = mkdtempSync(path.join(tmpdir(), "ps-audit-"));
const chrome = spawn(CHROME, [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--mute-audio",
    "--hide-scrollbars",
    "about:blank",
]);
const endpoint = await new Promise((resolve, reject) => {
    let said = "";

    chrome.stderr.on("data", (chunk) => {
        said += chunk;
        const at = /DevTools listening on (ws:\S+)/.exec(said);
        if (at) resolve(at[1]);
    });
    chrome.on("exit", () => reject(new Error(`Chrome did not start: ${said}`)));
});
const socket = new WebSocket(endpoint);

await new Promise((resolve) => (socket.onopen = resolve));

let lastId = 0;
const waiting = new Map();
const listeners = new Map();

socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);

    if (message.id) {
        waiting.get(message.id)?.(message);
        waiting.delete(message.id);
    } else {
        listeners.get(message.sessionId)?.(message);
    }
};

const send = (method, params = {}, sessionId) =>
    new Promise((resolve) => {
        const id = (lastId += 1);
        const timer = setTimeout(() => {
            waiting.delete(id);
            resolve({ error: { message: `${method} timed out` } });
        }, 20_000);

        waiting.set(id, (message) => {
            clearTimeout(timer);
            resolve(message);
        });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

const openTab = async () => {
    // A window each: a tab behind another draws no frames, so whatever a page measures for itself on
    // a resize stays at the width before, and reads as an overflow that is not there.
    const { targetId } = (
        await send("Target.createTarget", { url: "about:blank", newWindow: true })
    ).result;
    const { sessionId } = (await send("Target.attachToTarget", { targetId, flatten: true })).result;
    const tab = { inFlight: new Set(), lastAt: Date.now(), refused: [] };
    const cdp = (method, params) => send(method, params, sessionId);

    listeners.set(sessionId, ({ method, params }) => {
        if (method === "Fetch.requestPaused") {
            const { request, requestId } = params;
            const allowed =
                request.method === "GET" || /\/api\/(auth|media-token|art-token)/.test(request.url);

            if (allowed) {
                void cdp("Fetch.continueRequest", { requestId });
            } else {
                tab.refused.push(`${request.method} ${new URL(request.url).pathname}`);
                void cdp("Fetch.fulfillRequest", {
                    requestId,
                    responseCode: 409,
                    responseHeaders: [{ name: "content-type", value: "application/json" }],
                    body: Buffer.from(
                        JSON.stringify({ error: "The audit saves nothing", code: "CONFLICT" })
                    ).toString("base64"),
                });
            }
        } else if (method === "Page.javascriptDialogOpening") {
            void cdp("Page.handleJavaScriptDialog", { accept: false });
        } else if (method === "Network.requestWillBeSent") {
            if (/\/api\/(?!art|events|stream|activity)/.test(params.request.url)) {
                tab.inFlight.add(params.requestId);
            }
            tab.lastAt = Date.now();
        } else if (/Network\.loading(Finished|Failed)/.test(method)) {
            tab.inFlight.delete(params.requestId);
            tab.lastAt = Date.now();
        }
    });

    await cdp("Page.enable");
    await cdp("Network.enable");
    await cdp("Fetch.enable", { patterns: [{ urlPattern: "*/api/*" }] });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await cdp("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });

    tab.cdp = cdp;
    tab.run = async (fn, ...args) => {
        const { result, error } = await cdp("Runtime.evaluate", {
            expression: `(${fn})(${args.map((arg) => JSON.stringify(arg)).join()})`,
            awaitPromise: true,
            returnByValue: true,
        });

        if (error || result.exceptionDetails) {
            throw new Error(error?.message ?? result.exceptionDetails.exception?.description);
        }

        return result.result.value;
    };
    tab.width = (width) =>
        cdp("Emulation.setDeviceMetricsOverride", {
            width,
            height: width < 700 ? 915 : 1180,
            deviceScaleFactor: 1,
            mobile: true,
        });
    /** Settled: the shell is up, nothing asked for, and quiet for a moment. */
    tab.settle = async (limit, quiet = 600) => {
        const until = Date.now() + limit;

        while (Date.now() < until) {
            await sleep(150);
            if (tab.inFlight.size > 0 || Date.now() - tab.lastAt < quiet) continue;
            const ready = await tab
                .run(
                    () =>
                        document.readyState === "complete" &&
                        document.body.innerText.trim().length > 20 &&
                        !document.querySelector("[class*=PageLoader], .mantine-Loader-root")
                )
                .catch(() => false);
            if (ready) return true;
        }

        return false;
    };
    tab.go = async (route) => {
        tab.inFlight.clear();
        tab.lastAt = Date.now();
        await cdp("Page.navigate", { url: BASE + route });

        return tab.settle(25_000);
    };

    return tab;
};

// ── The sweep ───────────────────────────────────────────────────────────────────────────────────

const problems = [];
const notes = [];
const record = (route, width, after, result) => {
    for (const kind of ["page", "spill", "cut", "small"]) {
        const found = kind === "page" ? (result.page?.from ?? {}) : result[kind];
        const entries = Object.entries(found);

        if (kind === "page" && result.page && entries.length === 0) {
            entries.push(["(not found)", { n: 1, by: result.page.by, words: "" }]);
        }
        for (const [where, { n, by, words }] of entries) {
            problems.push({ kind, route: nameOf(route), width, after, where, n, by, words });
        }
    }
};

const shots = path.join(AUDIT, "shots");

if (flag("shots")) mkdirSync(shots, { recursive: true });

const sweep = async (tab, route) => {
    await tab.width(412);

    if (!(await tab.go(route))) notes.push(`${nameOf(route)}: still loading when measured`);

    const landed = await tab.run(() => location.pathname + location.search);

    if (landed.split("?")[0] !== route.split("?")[0]) notes.push(`${nameOf(route)} → ${landed}`);

    // Pressing is its own pass, at one width: the plain sweep has the others.
    for (const width of flag("press") ? [412] : WIDTHS) {
        await tab.width(width);
        await sleep(350);

        const result = await tab.run(measure);

        record(route, width, null, result);
        if (result.errored && width === 412) notes.push(`${nameOf(route)}: shows an error`);
        if (flag("shots") && width === 412) {
            const { result: shot } = await tab.cdp("Page.captureScreenshot", { format: "png" });
            const file = `${nameOf(route).replace(/[^\w]+/g, "_")}.png`;

            writeFileSync(path.join(shots, file), Buffer.from(shot.data, "base64"));
        }
    }

    if (!flag("press")) return;

    const already = new Set(
        problems.filter((p) => p.route === nameOf(route)).map((p) => p.kind + p.where)
    );

    const pressable = await tab.run(controls);

    for (const [at, [n, label]] of pressable.entries()) {
        if (Date.now() > deadline) {
            notes.push(
                `${nameOf(route)}: ${pressable.length - at} of ${pressable.length} controls not pressed`
            );
            break;
        }

        const pressed = await tab.run((at) => {
            const el = document.querySelector(`[data-audit-press="${at}"]`);
            if (!el?.isConnected) return false;
            el.click();
            return true;
        }, n);

        if (!pressed) continue;

        await sleep(250);
        await tab.settle(1_500, 250);

        const result = await tab.run(measure).catch(() => null);

        if (result) {
            for (const kind of ["spill", "cut", "small"]) {
                for (const where of Object.keys(result[kind])) {
                    if (already.has(kind + where)) delete result[kind][where];
                    else already.add(kind + where);
                }
            }
            record(route, 412, label, result);
        }

        const away = await tab.run(() => location.pathname + location.search);

        if (away !== landed) {
            await tab.go(route);
            await tab.run(controls);
        } else {
            for (const type of ["keyDown", "keyUp"]) {
                await tab.cdp("Input.dispatchKeyEvent", {
                    type,
                    key: "Escape",
                    code: "Escape",
                    windowsVirtualKeyCode: 27,
                });
            }
            await sleep(200);
        }
    }
};

const started = Date.now();
const deadline = started + Number(option("budget") ?? BUDGET) * 1_000;
let failed = false;

try {
    const first = await openTab();

    // Only for its origin: signing in is one request, not the form.
    await first.cdp("Page.navigate", { url: `${BASE}/login` });
    for (
        let i = 0;
        i < 100 &&
        !(await first
            .run(() => location.pathname === "/login" && document.readyState !== "loading")
            .catch(() => false));
        i += 1
    ) {
        await sleep(200);
    }

    const status = await first.run(
        async (body, domain) => {
            localStorage.setItem("ps:domain", domain);
            return (
                await fetch("/api/auth/login", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify(body),
                })
            ).status;
        },
        { email: account.email, password: account.password },
        account.domain
    );

    if (status !== 200) throw new Error(`Signing in answered ${status}: is audit:serve up?`);

    const queue = [...routes];
    const tabs = [first];

    while (tabs.length < Math.min(TABS, routes.length)) tabs.push(await openTab());

    await Promise.all(
        tabs.map(async (tab) => {
            for (let route = queue.shift(); route; route = queue.shift()) {
                if (flag("press") && Date.now() > deadline) {
                    notes.push(`${nameOf(route)}: not reached`);
                    continue;
                }
                await sweep(tab, route).catch((error) =>
                    notes.push(`${nameOf(route)}: ${error.message}`)
                );
            }
        })
    );
} catch (error) {
    failed = true;
    console.error(`✗ ${error.message}`);
} finally {
    socket.close();
    await new Promise((resolve) => {
        chrome.once("exit", resolve);
        chrome.kill();
        setTimeout(resolve, 3_000);
    });
    try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
        // A temporary folder Chrome still holds; the system clears it.
    }
}

// Nothing was measured, and four zeros would read as nothing wrong.
if (failed) process.exit(1);

// ── The report: one line a cause, not one a page ────────────────────────────────────────────────

const HEADINGS = {
    page: "Scrolls sideways",
    spill: "Runs out of its box",
    cut: "Cut off without an ellipsis",
    small: "Under 44px to press",
};
const report = option("out") ?? path.join(AUDIT, "report.json");

writeFileSync(report, JSON.stringify({ problems, notes }, null, 2));

for (const [kind, heading] of Object.entries(HEADINGS)) {
    const causes = new Map();

    for (const problem of problems.filter((p) => p.kind === kind)) {
        const cause = causes.get(problem.where) ?? {
            by: 0,
            routes: new Set(),
            widths: new Set(),
            words: "",
            after: new Set(),
        };

        cause.by = Math.max(cause.by, problem.by);
        cause.routes.add(problem.route);
        cause.widths.add(problem.width);
        cause.words ||= problem.words.replace(/\s+/g, " ");
        if (problem.after) cause.after.add(problem.after.replace(/\s+/g, " "));
        causes.set(problem.where, cause);
    }

    console.log(`\n${heading}: ${causes.size}`);
    for (const [where, c] of [...causes].sort((a, b) => b[1].by - a[1].by)) {
        const at = [...c.routes];

        console.log(
            `  ${where}  by ${c.by}px @${[...c.widths].join("/")}  ` +
                `${at.slice(0, 3).join(" ")}${at.length > 3 ? ` +${at.length - 3}` : ""}` +
                `${c.after.size ? `  after "${[...c.after][0]}"` : ""}  “${c.words}”`
        );
    }
}

if (notes.length > 0) console.log(`\nNotes:\n${notes.map((note) => `  ${note}`).join("\n")}`);
console.log(
    `\n${routes.length} pages in ${Math.round((Date.now() - started) / 1000)} s → ${report}`
);
process.exit(problems.some((p) => p.kind === "page") ? 1 : 0);
