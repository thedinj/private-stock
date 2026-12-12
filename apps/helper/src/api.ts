import {
    desktopClaimResultSchema,
    type DesktopClaimResult,
    type DesktopResult,
} from "@private-stock/core";

import type { HelperConfig } from "./config.js";

/**
 * The two routes the helper calls (§5d "A second reading on the desktop").
 *
 * The server is reached the way any LAN browser reaches it, through the proxy; a private address
 * is the second half of the credential. If the proxy's certificate is the proxy's own, run.ps1
 * points NODE_EXTRA_CA_CERTS at it.
 */

const REQUEST_TIMEOUT_MS = 60_000;

const call = async (config: HelperConfig, route: string, body: unknown): Promise<unknown> => {
    const response = await fetch(new URL(route, config.server), {
        method: "POST",
        headers: { authorization: `Bearer ${config.key}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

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
