import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import * as tls from "node:tls";

import {
    desktopClaimResultSchema,
    type DesktopClaimResult,
    type DesktopResult,
} from "@private-stock/core";

import { HELPER_DIR, type HelperConfig } from "./config.js";

/**
 * The two routes the helper calls (§5d "A second reading on the desktop").
 *
 * The server is reached the way any LAN browser reaches it, through the proxy; a private address
 * is the second half of the credential.
 */

/**
 * On the LAN the proxy signs with its own authority (`tls internal`), which Node does not trust.
 * Its root, copied beside the helper as proxy-ca.crt, is added to the trusted set here rather than
 * through NODE_EXTRA_CA_CERTS -- that is read only at startup, so `pnpm helper` run by hand failed
 * where run.ps1 worked.
 */
const proxyCa = path.join(HELPER_DIR, "proxy-ca.crt");

if (existsSync(proxyCa)) {
    tls.setDefaultCACertificates([
        ...tls.getCACertificates("default"),
        readFileSync(proxyCa, "utf8"),
    ]);
}

/** fetch says only "fetch failed"; the reason is in its cause. */
const reason = (error: unknown): string => {
    const cause =
        error instanceof Error
            ? (error.cause as { code?: string; message?: string } | undefined)
            : undefined;
    const message = error instanceof Error ? error.message : String(error);

    return cause ? `${message} (${cause.code ?? cause.message})` : message;
};

const REQUEST_TIMEOUT_MS = 60_000;

const call = async (config: HelperConfig, route: string, body: unknown): Promise<unknown> => {
    let response: Response;

    try {
        response = await fetch(new URL(route, config.server), {
            method: "POST",
            headers: { authorization: `Bearer ${config.key}`, "content-type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    } catch (error) {
        throw new Error(reason(error));
    }

    if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(`${route} answered ${response.status}: ${detail.slice(0, 300)}`);
    }

    return response.json();
};

export const claim = async (config: HelperConfig, exclude: string[]): Promise<DesktopClaimResult> =>
    desktopClaimResultSchema.parse(
        await call(config, "/api/desktop/claim", {
            limit: config.batch,
            exclude: exclude.slice(-200),
        })
    );

export const post = async (config: HelperConfig, result: DesktopResult): Promise<void> => {
    await call(config, "/api/desktop/result", result);
};
