import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

/**
 * The helper's own settings (§5d "A second reading on the desktop").
 *
 * A file beside it, not a `Setting` row: they describe this machine -- when it is free, what has
 * to finish first, whether it may sleep -- which the NAS neither knows nor should decide. The key
 * is here too, made on the OCR tab and pasted in. The file is git-ignored; the example is not.
 */

export const HELPER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "a time as HH:MM");

export const helperConfigSchema = z.object({
    /** The library's address as this machine reaches it, such as `https://nas.lan:9443`. */
    server: z.string().url(),
    key: z.string().startsWith("psd_"),
    /** When to stop taking new items, local time. The item in hand is finished. */
    until: clock.default("05:00"),
    /**
     * A Windows scheduled task to wait for before starting, if any: work that has to finish first
     * on this machine, whose disks and network the helper would otherwise compete with.
     */
    waitForTask: z.string().min(1).nullable().default(null),
    /** Put the machine to sleep when done -- unless somebody has used it in the last while. */
    sleepAfter: z.boolean().default(false),
    /** Items asked for at a time. */
    batch: z.number().int().min(1).max(40).default(20),
});
export type HelperConfig = z.infer<typeof helperConfigSchema>;

export const loadHelperConfig = (
    file = path.join(HELPER_DIR, "helper.config.json")
): HelperConfig => {
    let raw: string;

    try {
        raw = readFileSync(file, "utf8");
    } catch {
        throw new Error(
            `No helper config at ${file}. Copy helper.config.example.json beside it and fill it in.`
        );
    }

    return helperConfigSchema.parse(JSON.parse(raw));
};
