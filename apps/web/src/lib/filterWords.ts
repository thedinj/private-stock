import {
    BITRATE_BANDS,
    DURATION_BANDS,
    FPS_BANDS,
    RESOLUTION_BANDS,
    SIZE_BANDS,
    describeRange,
    type FilterGroup,
    type FilterMeasure,
    type FilterRule,
    type NameOrigin,
    type RangeBand,
} from "@private-stock/core";

import { facetLabel, facetLabelPlural } from "./facetLabels";
import type { DateAxis, DayRange } from "./libraryQuery";

/**
 * A filter's rules and groups in words (§14e).
 *
 * **Never "AND" and "OR".** The research on boolean filters is consistent that people swap
 * them -- "photos of Mum and Dad" usually means either -- so the screen says what a group
 * does: *all of*, *without*, and alternatives joined by a lowercase "or" ("Son or Daughter"),
 * the one reading of that word nobody gets backwards. One module for the chips above the grid, the
 * facet captions and the Advanced editor, so a group reads the same wherever it is shown.
 */

export const MEASURE_LABELS: Record<
    FilterMeasure,
    { name: string; bands: RangeBand[]; unit: string }
> = {
    durationSec: { name: "Length", bands: DURATION_BANDS, unit: "sec" },
    bitrateKbps: { name: "Bit rate", bands: BITRATE_BANDS, unit: "kbps" },
    fps: { name: "Frame rate", bands: FPS_BANDS, unit: "fps" },
    resolution: { name: "Resolution", bands: RESOLUTION_BANDS, unit: "px" },
    sizeMb: { name: "Size", bands: SIZE_BANDS, unit: "MB" },
};

/** "3+ stars", "2 stars or fewer", "3–4 stars": one band, one phrase. */
export const describeRating = (min: number | null, max: number | null): string =>
    min !== null && max !== null
        ? min === max
            ? `${min} ${min === 1 ? "star" : "stars"}`
            : `${min}–${max} stars`
        : min !== null
          ? `${min}+ stars`
          : `${max} stars or fewer`;

/**
 * A facet's count in words (§14e "How many"): "1 performer", "2–3 keywords", "4+ sources",
 * "2 performers or fewer". Both ends inclusive, as the rule's are.
 */
export const describeTagCount = (kind: string, min: number | null, max: number | null): string => {
    const noun = (n: number): string =>
        (n === 1 ? facetLabel(kind) : facetLabelPlural(kind)).toLowerCase();

    if (min !== null && max !== null) {
        return min === max ? `${min} ${noun(min)}` : `${min}–${max} ${noun(max)}`;
    }

    if (min !== null) return `${min}+ ${noun(2)}`;

    return `${max ?? 0} ${noun(max ?? 0)} or fewer`;
};

/** What each date filter is called, at the front of its chip and on its row (§14e "Dates"). */
const DATE_LABELS: Record<DateAxis, string> = {
    added: "Added",
    captured: "Captured",
};

/**
 * Month names written out here rather than by `Intl`, so a chip reads the same on every device
 * and in every test -- "3 Oct 2026", day first, which no locale setting can turn into 10/3.
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const dayParts = (day: string): { year: string; month: string; date: number } => {
    const [year = "", month = "", date = ""] = day.split("-");

    return { year, month: MONTHS[Number(month) - 1] ?? month, date: Number(date) };
};

/**
 * A date filter in words, or null when it is open at both ends: "since 3 Oct 2026", "until 3
 * Oct 2026", "on 3 Oct 2026", "1–15 Oct 2025", "28 Sep – 3 Oct 2025".
 *
 * A range says its shared month and year once, as people write one. "Since" and "until" rather
 * than "on or after" and "on or before": the chip has to be short, and the panel row it came
 * from says that both ends are inclusive.
 */
export const describeDays = (range: DayRange): string | null => {
    const { from, to } = range;

    if (from === null && to === null) return null;

    const whole = (day: string): string => {
        const { year, month, date } = dayParts(day);

        return `${date} ${month} ${year}`;
    };

    if (to === null) return `since ${whole(from as string)}`;
    if (from === null) return `until ${whole(to)}`;
    if (from === to) return `on ${whole(from)}`;

    const start = dayParts(from);
    const end = dayParts(to);

    if (start.year === end.year && start.month === end.month) {
        return `${start.date}–${end.date} ${end.month} ${end.year}`;
    }

    if (start.year === end.year) {
        return `${start.date} ${start.month} – ${whole(to)}`;
    }

    return `${whole(from)} – ${whole(to)}`;
};

/** A date filter as its chip says it -- "Added since 3 Oct 2026" -- or null when it is unset. */
export const describeDateFilter = (axis: DateAxis, range: DayRange): string | null => {
    const days = describeDays(range);

    return days === null ? null : `${DATE_LABELS[axis]} ${days}`;
};

/** How a filter names its tags and libraries; ids it cannot name are said to be unavailable. */
export interface FilterNames {
    tag: (tagId: string) => string | undefined;
    root: (rootId: string) => string | undefined;
    /** The viewer's review passes (§14d). Optional: only the chips and the summary name them. */
    reviewPass?: (passId: string) => string | undefined;
}

/**
 * A review pass filter in words (§14d): "Reviewed for Players", "Not yet reviewed for Wins".
 * The chips and the sidebar's summary say it the same way. A pass the viewer has no name for --
 * deleted, or somebody else's in a shared view -- is still said as one.
 */
export const describeReviewFilter = (
    passId: string,
    reviewed: boolean,
    names: FilterNames
): string =>
    `${reviewed ? "Reviewed" : "Not yet reviewed"} for ${names.reviewPass?.(passId) ?? "a review pass"}`;

/**
 * How a video came by its performer (§14i "Where names come from"), as the chart's legend and a
 * chip say it -- "Tagged by hand", "Waiting for you to check".
 */
export const NAME_ORIGIN_LABELS: Record<NameOrigin, string> = {
    hand: "Tagged by hand",
    face: "Found by a face match",
    onScreen: "Found from a name on screen",
    filename: "Found in the file's name",
    namedOnly: "Waiting for you to check",
};

/** "saved on 2026-03-02", "saved from 2026-03-02", "saved 2026-03-02 – 2026-03-09". */
const describeSaved = (from: string | undefined, to: string | undefined): string => {
    if (from && to) return from === to ? `saved on ${from}` : `saved ${from} – ${to}`;

    return from ? `saved from ${from}` : `saved until ${to ?? ""}`;
};

/**
 * The keywords asked of a performer or a source (§6): "redhead and retired" is one performer who
 * is both, "redhead or retired" either. A name the viewer may not see is said as unavailable.
 */
const describeKeywords = (
    rule: Extract<FilterRule, { t: "described" }>,
    names: FilterNames
): string =>
    listOf(
        rule.ids.map((id) => names.tag(id) ?? "an unavailable keyword"),
        rule.match === "all" ? "and" : "or"
    );

export const describeRule = (rule: FilterRule, names: FilterNames): string => {
    switch (rule.t) {
        case "tag":
            return names.tag(rule.id) ?? "an unavailable tag";
        case "favTags":
            return `my favourite ${facetLabelPlural(rule.kind).toLowerCase()}`;
        case "honoredTags":
            return `my honoured ${facetLabelPlural(rule.kind).toLowerCase()}`;
        case "untagged":
            return `no ${facetLabel(rule.kind).toLowerCase()} yet`;
        case "tagCount":
            return describeTagCount(rule.kind, rule.min ?? null, rule.max ?? null);
        case "described":
            return `${facetLabel(rule.kind).toLowerCase()} tagged ${describeKeywords(rule, names)}`;
        case "favorite":
            return "favourites";
        case "unrated":
            return "unrated";
        case "rating":
            return describeRating(rule.min ?? null, rule.max ?? null);
        case "watched":
            return rule.value === "yes" ? "watched" : "not watched";
        case "measure": {
            const { name, bands, unit } = MEASURE_LABELS[rule.measure];

            return `${name.toLowerCase()} ${describeRange(bands, rule.min ?? null, rule.max ?? null, unit) ?? "any"}`;
        }
        case "orientation":
            return rule.value;
        case "animated":
            return rule.value === "yes" ? "animated" : "stills";
        case "kind":
            return rule.value === "video" ? "videos" : "photos";
        case "root":
            return `in ${names.root(rule.id) ?? "an unavailable library"}`;
        case "nameOrigin":
            return NAME_ORIGIN_LABELS[rule.value].toLowerCase();
        case "saved":
            return describeSaved(rule.from, rule.to);
    }
};

/** "Son, Daughter or Aunt": a list read as alternatives, or with a final "and" as requirements. */
const listOf = (parts: string[], last: "or" | "and"): string =>
    parts.length < 2
        ? (parts[0] ?? "")
        : `${parts.slice(0, -1).join(", ")} ${last} ${parts[parts.length - 1]}`;

/**
 * One rule turned around, for a `none` group: "without Grandma", "not unrated".
 *
 * A tag is something an item has, a mark or a measure something it is. None's "without" is
 * said the positive way round -- "with any performer" -- because "without no performer yet" is
 * the double negative the chip was redrawn to get rid of.
 */
const negated = (rule: FilterRule, names: FilterNames): string => {
    if (rule.t === "untagged") return `with any ${facetLabel(rule.kind).toLowerCase()}`;

    if (rule.t === "described") return `without a ${describeRule(rule, names)}`;

    const has = rule.t === "tag" || rule.t === "favTags" || rule.t === "honoredTags";

    return `${has ? "without" : "not"} ${describeRule(rule, names)}`;
};

/**
 * One group as a phrase: "Son or Daughter", "all of Son, Daughter", "without Grandma and not
 * unrated".
 *
 * An "any" group is its alternatives joined by "or". It used to be "any of Son, Daughter", and
 * beside the ♥ that came out as "any of my favourite performers, no performer yet" -- which
 * reads as "any favourite" followed by a second, separate condition. A "none" group negates
 * each rule and joins them with "and", which is what "none of" means and needs no operator to
 * explain it. "All of" keeps its words: "Son and Daughter" is the phrase people read as either.
 */
export const describeGroup = (group: FilterGroup, names: FilterNames): string => {
    if (group.match === "none") {
        return listOf(
            group.rules.map((rule) => negated(rule, names)),
            "and"
        );
    }

    const parts = group.rules.map((rule) => describeRule(rule, names));

    if (group.match === "any" || parts.length === 1) return listOf(parts, "or");

    return `all of ${parts.join(", ")}`;
};
