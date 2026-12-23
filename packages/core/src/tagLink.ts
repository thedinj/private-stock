import { z } from "zod";

/**
 * A tag's links (§6 "A tag's links"): somebody's own site, a source's page, an article about a
 * keyword. Addresses the browser follows; the server never contacts one.
 */

export const TAG_LINKS_MAX = 50;
export const TAG_LINK_URL_MAX = 500;

const MESSAGE = "This is not a web address";

/**
 * The address as it is stored, or null for anything that is not one. It becomes an `href` on
 * everybody's screen, so only http(s) gets through, and never with a login in it. Typed without
 * its scheme, as people type them, it is taken as https.
 */
const normalizeLink = (typed: string): string | null => {
    const text = typed.trim();
    const bare = /^[^\s/?#:@\\]+\.[^\s/?#:@\\]+(:\d+)?([/?#]|$)/.test(text);
    const address = bare ? `https://${text}` : text;

    // A browser drops tabs and newlines from a URL, so they could hide what is being opened.
    if (/\s/.test(address) || !/^https?:\/\/[^/?#\\]/i.test(address) || !URL.canParse(address)) {
        return null;
    }

    const url = new URL(address);

    return url.username || url.password ? null : url.href;
};

export const tagLinkSchema = z.string().transform((typed, ctx) => {
    const url = normalizeLink(typed);

    if (url === null || url.length > TAG_LINK_URL_MAX) {
        ctx.addIssue({ code: "custom", message: url === null ? MESSAGE : "This is too long" });
        return z.NEVER;
    }

    return url;
});

/** The address without what every one has: "example.com/jane". */
const shortLink = (url: string): string =>
    url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");

const siteOf = (url: string): string => shortLink(url).replace(/[/?#].*$/, "");

/**
 * A tag's links as they are shown: alphabetical, each by its site alone ("example.com"), or by its
 * whole address where the tag has several on that site and the site would not say which.
 */
export const tagLinksShown = (urls: string[]): { url: string; label: string }[] => {
    const perSite = new Map<string, number>();

    for (const url of urls) {
        perSite.set(siteOf(url), (perSite.get(siteOf(url)) ?? 0) + 1);
    }

    return urls
        .map((url) => ({
            url,
            label: (perSite.get(siteOf(url)) ?? 0) > 1 ? shortLink(url) : siteOf(url),
        }))
        .sort((a, b) => a.label.localeCompare(b.label) || a.url.localeCompare(b.url));
};
