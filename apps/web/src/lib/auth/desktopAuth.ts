import { createHash, timingSafeEqual } from "node:crypto";

import {
    AuthenticationError,
    AuthorizationError,
    DESKTOP_KEY_PREFIX,
    SETTING_KEYS,
} from "@private-stock/core";
import { settingRepo } from "@private-stock/db";

import { isPrivateRequest } from "../services/setupService";

/**
 * The desktop helper's credential (§5d "A second reading on the desktop").
 *
 * Not a user: the helper acts for nobody, reads nothing anyone could see, and writes only its own
 * stage's outcomes and text. So it is not another verifier feeding `contextFor`, which would hand
 * it a user's whole reach; it is one key, good for the two helper routes and nothing else.
 *
 * - **Stored as a digest.** The key is random enough that a plain SHA-256 is all the stretching it
 *   needs, and a database copy then holds nothing that opens the routes.
 * - **Answered on the local network only**, by the same rule that guards first-time setup (§12):
 *   the address a trusted proxy vouched for has to be private. The helper runs on a machine in the
 *   house; nothing outside it has a reason to call these routes, and a key that leaked out of the
 *   house is still refused. Outside production there is no proxy to vouch, and `pnpm dev` is
 *   answered regardless.
 */

export const hashDesktopKey = (key: string): string =>
    createHash("sha256").update(key).digest("hex");

const bearer = (request: Request): string => {
    const header = request.headers.get("authorization") ?? "";

    return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
};

export const requireDesktop = (request: Request): void => {
    if (process.env.NODE_ENV === "production" && !isPrivateRequest(request)) {
        throw new AuthorizationError("The desktop helper is answered on the local network only");
    }

    const key = bearer(request);
    const stored = settingRepo.get<string | null>(SETTING_KEYS.desktopKeyHash, null);

    if (!stored || !key.startsWith(DESKTOP_KEY_PREFIX)) {
        throw new AuthenticationError("Not a desktop helper key");
    }

    const given = Buffer.from(hashDesktopKey(key), "hex");
    const expected = Buffer.from(stored, "hex");

    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        throw new AuthenticationError("Not a desktop helper key");
    }
};
