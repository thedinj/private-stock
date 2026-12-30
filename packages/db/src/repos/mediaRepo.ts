import { randomUUID } from "node:crypto";

import {
    groupsArePersonal,
    groupsReadUserMedia,
    mediaKinds,
    isShuffle,
    naturalDirection,
    itemsReadingHandle,
    PLAYBACK_RULES,
    searchTerms,
    rowidShuffleParams,
    rulesIn,
    type DomainKind,
    type FilterGroup,
    type FilterMeasure,
    type FilterRule,
    type KeywordsOn,
    type MediaKind,
    type MediaQuery,
    clearOutSwitchesOf,
} from "@private-stock/core";

import { db } from "../db.js";
import type { ArtifactKind, ArtifactRow } from "./artifactRepo.js";
import { PILE_GOES_IDS, pileParams } from "./clearOutRepo.js";
import * as mentionRepo from "./mentionRepo.js";
import * as nameProposalRepo from "./nameProposalRepo.js";
import * as searchRepo from "./searchRepo.js";
import * as tagRepo from "./tagRepo.js";
import { SAVED_AT_MS, nameOriginRuleSql } from "./itemFacts.js";
import { keywordsAmong } from "./tagKeywordRepo.js";
import {
    allTagsIdsSql,
    allTagsSql,
    anyTagSql,
    describedItemsSql,
    keywordedItemsSql,
} from "./tagSql.js";
import { NEVER_OPENED, STARTED, WATCHED } from "./userMediaRepo.js";

/**
 * The library query.
 *
 * Two rules from the architecture are enforced structurally here:
 *
 *  - **`userId` is always an explicit parameter** (§6). It is not read from ambient state,
 *    so forgetting it is a type error rather than a privacy leak.
 *  - **Nothing subjective lives on `Media`** — rating, favourite and resume position come
 *    from a LEFT JOIN on `UserMedia`, so a new account sees the whole library with empty
 *    ratings rather than nothing.
 */

export interface MediaListRow {
    id: string;
    kind: "image" | "video";
    title: string | null;
    durationMs: number | null;
    width: number | null;
    height: number | null;
    addedAt: string;
    capturedAt: string | null;
    probedAt: string | null;
    sizeBytes: number | null;
    relPath: string | null;
    coverPath: string | null;
    coverGeneratedAt: string | null;
    previewPath: string | null;
    previewGeneratedAt: string | null;
    /** Set only when a web-safe rendition is complete and playable. */
    websafePath: string | null;
    websafeHeight: number | null;
    /**
     * The probe facts `assessPlayback` reads, so a list row can say whether it plays (§8b).
     *
     * Plain columns on the row already being read -- no join, no second page -- which is what
     * made putting `directPlay` on every tile cheaper than asking for it separately (§14g).
     */
    container: string | null;
    codec: string | null;
    videoProfile: string | null;
    pixFmt: string | null;
    audioCodec: string | null;
    rating: number | null;
    favorite: 1 | null;
    /** Whether this viewer has watched it, by `WATCHED` (§14b): 1 or 0, never null. */
    watched: 0 | 1;
}

export interface CreateMediaInput {
    kind: "image" | "video";
    title: string;
    fileId: string;
}

export const createForFile = (input: CreateMediaInput): string => {
    const id = randomUUID();

    db.transaction(() => {
        db.prepare(
            `INSERT INTO "Media" ("id", "kind", "title", "updatedAt")
             VALUES (?, ?, ?, CURRENT_TIMESTAMP)`
        ).run(id, input.kind, input.title);

        db.prepare(
            `INSERT INTO "MediaFileLink" ("id", "mediaId", "fileId", "role")
             VALUES (?, ?, ?, 'original')`
        ).run(randomUUID(), id, input.fileId);
    })();

    return id;
};

export const findMediaIdForFile = (fileId: string): string | undefined => {
    const row = db
        .prepare(`SELECT "mediaId" FROM "MediaFileLink" WHERE "fileId" = ? AND "role" = 'original'`)
        .get(fileId) as { mediaId: string } | undefined;

    return row?.mediaId;
};

/**
 * Follow a renamed or moved file with its title (§12b "A renamed file is the same file").
 *
 * A title is derived from the file's name when the item is created, so after a rename it went on
 * showing the old name for good. Replaced only while it still is the old name's title — a title
 * that says anything else was set deliberately and is left alone. The search document is the
 * caller's to refresh (`searchRepo.requestReindex`), once for the batch.
 */
export const retitleAfterMove = (mediaId: string, fromTitle: string, toTitle: string): boolean =>
    fromTitle !== toTitle &&
    db
        .prepare(
            `UPDATE "Media" SET "title" = ?, "updatedAt" = CURRENT_TIMESTAMP
              WHERE "id" = ? AND ("title" = ? OR "title" IS NULL)`
        )
        .run(toTitle, mediaId, fromTitle).changes > 0;

export interface MediaBasicRow {
    id: string;
    kind: "image" | "video";
    durationMs: number | null;
    width: number | null;
    height: number | null;
    probedAt: string | null;
    container: string | null;
    codec: string | null;
    videoProfile: string | null;
    pixFmt: string | null;
    audioCodec: string | null;
}

/**
 * The bare facts about one item, with no user join and no access check.
 *
 * For worker jobs, which act on behalf of the system rather than a person. Anything serving
 * a request must use `findDetail` instead — it takes `userId` and the accessible root ids,
 * so an access check cannot be forgotten (§6).
 */
export const findBasic = (mediaId: string): MediaBasicRow | undefined =>
    db
        .prepare(
            `SELECT "id", "kind", "durationMs", "width", "height", "probedAt", "container",
                    "codec", "videoProfile", "pixFmt", "audioCodec"
               FROM "Media" WHERE "id" = ?`
        )
        .get(mediaId) as MediaBasicRow | undefined;

export interface TranscodeCandidateRow {
    id: string;
    fileId: string;
    /** Needed to tell an MKV from a WebM, which ffprobe cannot. */
    relPath: string;
    kind: "image" | "video";
    container: string | null;
    codec: string | null;
    videoProfile: string | null;
    pixFmt: string | null;
    audioCodec: string | null;
    probedAt: string | null;
}

/**
 * Probed videos a browser cannot play that have no finished web-safe rendition (§8).
 *
 * Filtered for playability **in SQL**, by `playbackBlockedSql`. It used to return any probed
 * video and leave the verdict to the caller, which with a `LIMIT` meant the first 500 rows --
 * nearly all of them playable in any library -- were fetched, discarded, and fetched again five
 * minutes later, and the files that needed a rendition were never reached. The SQL translation
 * is held to `assessPlayback` by `playbackFilter.test.ts`, and the callers still ask the verdict
 * of what comes back, so the TypeScript keeps the last word.
 */
export const listTranscodeCandidates = (profile: string, limit = 500): TranscodeCandidateRow[] =>
    db
        .prepare(
            `SELECT m."id" AS "id", fl."fileId" AS "fileId", f."relPath" AS "relPath",
                    m."kind", m."container", m."codec",
                    m."videoProfile", m."pixFmt", m."audioCodec", m."probedAt"
               FROM "Media" m
               JOIN "MediaFileLink" fl ON fl."mediaId" = m."id" AND fl."role" = 'original'
               JOIN "MediaFile" f ON f."id" = fl."fileId" AND f."state" = 'active'
              WHERE ${playbackBlockedSql()}
                AND NOT EXISTS (
                    SELECT 1 FROM "Variant" v
                     WHERE v."mediaId" = m."id" AND v."profile" = :profile AND v."ready" = 1
                )
              ORDER BY m."id"
              LIMIT :limit`
        )
        .all({ profile, limit }) as TranscodeCandidateRow[];

export interface ProbeResult {
    durationMs: number | null;
    width: number | null;
    height: number | null;
    codec: string | null;
    videoProfile: string | null;
    videoLevel: number | null;
    pixFmt: string | null;
    audioCodec: string | null;
    audioChannels: number | null;
    container: string | null;
    bitrate: number | null;
    fps: number | null;
    /** `r_frame_rate` as the rational it is, for editor export (§14d). */
    fpsNum: number | null;
    fpsDen: number | null;
    isVfr: boolean;
    timecodeStart: string | null;
    capturedAt: string | null;
    isAnimated: boolean;
}

export const applyProbe = (mediaId: string, probe: ProbeResult): void => {
    db.prepare(
        `UPDATE "Media"
            SET "durationMs" = ?, "width" = ?, "height" = ?, "codec" = ?, "container" = ?,
                "bitrate" = ?, "fps" = ?, "capturedAt" = ?, "isAnimated" = ?,
                "videoProfile" = ?, "videoLevel" = ?, "pixFmt" = ?,
                "audioCodec" = ?, "audioChannels" = ?,
                "fpsNum" = ?, "fpsDen" = ?, "isVfr" = ?, "timecodeStart" = ?,
                "probedAt" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ?`
    ).run(
        probe.durationMs,
        probe.width,
        probe.height,
        probe.codec,
        probe.container,
        probe.bitrate,
        probe.fps,
        probe.capturedAt,
        probe.isAnimated ? 1 : null,
        probe.videoProfile,
        probe.videoLevel,
        probe.pixFmt,
        probe.audioCodec,
        probe.audioChannels,
        probe.fpsNum,
        probe.fpsDen,
        probe.isVfr ? 1 : null,
        probe.timecodeStart,
        mediaId
    );
};

/**
 * The upright frame size, from the `timing` stage's header read (§14h): items probed before the
 * rotation was read hold the coded size, turned a quarter for upright phone video. Says whether
 * anything changed, so a tile is told only when its shape did.
 */
export const applyUprightSize = (
    mediaId: string,
    size: Pick<ProbeResult, "width" | "height">
): boolean =>
    db
        .prepare(
            `UPDATE "Media"
                SET "width" = ?, "height" = ?, "updatedAt" = CURRENT_TIMESTAMP
              WHERE "id" = ? AND ("width" IS NOT ? OR "height" IS NOT ?)`
        )
        .run(size.width, size.height, mediaId, size.width, size.height).changes > 0;

/** The `timing` stage's write: the editor-export facts alone (§14d). */
export const applyTiming = (
    mediaId: string,
    timing: Pick<ProbeResult, "fpsNum" | "fpsDen" | "isVfr" | "timecodeStart">
): void => {
    db.prepare(
        `UPDATE "Media"
            SET "fpsNum" = ?, "fpsDen" = ?, "isVfr" = ?, "timecodeStart" = ?,
                "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ?`
    ).run(timing.fpsNum, timing.fpsDen, timing.isVfr ? 1 : null, timing.timecodeStart, mediaId);
};

/**
 * Sort expressions, keyed so a caller can never inject one.
 *
 * Every sort ends with `m.id` as a tiebreaker. Without it, rows with equal sort values have
 * no stable order, and keyset paging silently skips or repeats items across page boundaries
 * — a bug that only shows up on real libraries where timestamps collide.
 */
/**
 * The ORDER BY for each sort, written to match a partial index exactly (§20).
 *
 * Every expression here is a bare column, and that is the whole point. The first version
 * wrapped three of them in COALESCE -- `COALESCE(m."durationMs", 0)` and friends -- to make
 * NULLs order predictably. It worked, and it silently cost a factor of ten thousand: an
 * ORDER BY over an *expression* cannot use an index on the column inside it, so SQLite fell
 * back to sorting the entire matching library into a temp B-tree on every page. Measured at
 * 200k items, that was 5.9 seconds per page for every sort, whether or not an index existed.
 *
 * NULLs now sort where SQLite puts them (first ascending, last descending) rather than being
 * coerced to zero. That is a visible behaviour change for unprobed items -- an unknown
 * duration no longer pretends to be 0:00 -- and it is the honest rendering anyway.
 */
/** `SORT_COLUMNS.random`'s permutation, which `fresh` bands. */
const SHUFFLE = `((:shuffleA * m."rowid" + :shuffleB) % :shufflePrime)`;

const SORT_COLUMNS: Record<MediaQuery["sort"], string> = {
    addedAt: `m."addedAt"`,
    capturedAt: `m."capturedAt"`,
    title: `m."title" COLLATE NOCASE`,
    duration: `m."durationMs"`,
    size: `m."listSize"`,
    /**
     * The one expression served by an index, because the index is on the expression itself:
     * `idx_Media_list_resolution` is built over `MIN("width", "height")`, and SQLite walks an
     * expression index when the ORDER BY spells the same expression. It is the rule above
     * rather than an exception to it -- what disables an index is an ORDER BY that differs from
     * it, and this one does not. Edit the two together, and the measure filter's too, which
     * defines resolution the same way.
     */
    resolution: `MIN(m."width", m."height")`,
    bitrate: `m."bitrate"`,
    fps: `m."fps"`,
    /**
     * The viewer's row, and always the viewer's: a shared filter resolving against its owner
     * asks about their *ratings*, not about when they last opened something (§6).
     *
     * Per-user, so no index on Media can serve it and each page sorts the matching set -- the
     * same position as `rating`, and held to the same budget by `pnpm bench`. Unviewed items
     * have no row or a null, and go last whichever way round (see `nullsLast`).
     */
    lastViewed: `um."lastViewedAt"`,
    // Rewritten to the overlay alias by `sortColumn` when the query resolves against
    // somebody else's ratings; every other column is the library's and needs no such care.
    rating: `um."rating"`,
    /**
     * A seeded permutation of rowids, sorted like any other column (§20).
     *
     * `(a * rowid + b) mod p` with `p` prime and above every rowid is a bijection, so this
     * orders the *matching* rows into a shuffle that is stable for a seed. It is applied after
     * the WHERE clause like every other sort, which is the whole point: the version it
     * replaced chose a window of the whole table's rowids first and filtered afterwards, so
     * a narrow filter -- favourites -- came back as a few items on page one and the rest
     * scattered over thousands of blank pages.
     *
     * An expression, so no index serves it and each page sorts the matching set. That is
     * the price of a shuffle that pages densely; `pnpm bench` holds it to budget. Integer
     * arithmetic throughout: `a * rowid` stays under p², far inside 64 bits.
     */
    random: SHUFFLE,
    /**
     * The shuffle, banded by how long since the viewer saw each item (§14j): never opened
     * highest, then seen over sixty days ago (or judged without a view), then seen lately. The
     * band is scaled past every permutation value, so it decides first and the seed orders
     * within it. Read descending like `random`. `a * rowid` stays under p², and 2p on top of
     * it is still far inside 64 bits.
     */
    /**
     * Where the item stands in the viewer's pour `:pourId` (§14j): the array index in the
     * stored JSON. A handful of rows, read for a set of thirty.
     */
    pour: `(SELECT j."key" FROM "Pour" p, json_each(p."itemsJson") j
             WHERE p."userId" = :userId AND p."id" = :pourId
               AND json_extract(j."value", '$.mediaId') = m."id")`,
    fresh: `((CASE WHEN ${NEVER_OPENED} THEN 2
                   WHEN um."lastViewedAt" >= datetime('now', '-60 days') THEN 0
                   ELSE 1 END) * :shufflePrime + ${SHUFFLE})`,
    // Not a column: relevance comes from the FTS join, handled by `fromClause`.
    /**
     * Negated, and that fixes a bug this column has had since it was written.
     *
     * `bm25()` returns a *negative* number where more negative is a better match, so best-first
     * is ascending. `naturalDirection` calls relevance `desc` -- which is the right word for
     * what a person means by it -- and the two together produced `ORDER BY score DESC`: the
     * worst matches first, on every relevance search ever run. Nothing failed, the results
     * looked plausible, and no test asserted an order. `searchRepo` even warns about this
     * exact mistake in the comment above `MATCH_JOIN_SQL`.
     *
     * Negating makes higher mean better, so the honest word and the correct order agree.
     *
     * Coalesced because the join is a LEFT JOIN: an item matched only by one of the viewer's
     * private tags has no document score (§6). Zero is worse than every real negated score,
     * so those land after the text matches rather than ahead of them.
     */
    relevance: `-COALESCE(search."score", 0)`,
    /**
     * Not a column either, and never paged here: a look's order is ranked in the web process and
     * kept there (§5e "Search runs in two passes"), and the database is only asked which of it the
     * rest of the query allows (`matchingIds`). Date added stands in for anything that reaches this
     * anyway.
     */
    look: `m."addedAt"`,
};

/**
 * The grid's FROM clause.
 *
 * Driven from `Media` alone. It used to start at `MediaFile`, because that is where the
 * filters lived -- active, classified as media, in an accessible root -- while the sorts
 * lived on `Media`. No index can serve a filter and an ordering that sit on different
 * tables, so the planner had no choice but to gather every match and sort it.
 *
 * The three filter inputs are now denormalised onto `Media` (see `init.ts`), which lets one
 * partial index cover filter and order together. The file table is not joined here at all:
 * everything the grid renders from it -- size, path -- came along with them.
 *
 * `UserMedia` is still a join, and has to be: it is per-viewer, so it cannot be denormalised
 * onto a shared row. It is an indexed lookup on the primary key, which costs one probe per
 * row of the page rather than per row of the library.
 */
/**
 * What a tile draws besides the item itself: cover, preview, web-safe rendition. One probe
 * each per row returned, never per row considered — callers join these only once the rows
 * are decided.
 */
const TILE_JOINS = `
    LEFT JOIN "Artifact" chosen ON chosen."id" = m."coverArtifactId"
    LEFT JOIN "Artifact" generated ON generated."mediaId" = m."id"
                                  AND generated."kind" = 'cover' AND generated."ordinal" = 0
    LEFT JOIN "Artifact" preview ON preview."mediaId" = m."id"
                                AND preview."kind" = 'preview' AND preview."ordinal" = 0
    LEFT JOIN "Variant" websafe ON websafe."mediaId" = m."id"
                              AND websafe."profile" = 'websafe' AND websafe."ready" = 1
`;

const BASE_FROM = `
    FROM "Media" m
    LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
    ${TILE_JOINS}
`;

/**
 * The original file behind a single item, as `f`.
 *
 * Separate from `BASE_FROM` on purpose. The list query deliberately stopped joining
 * `MediaFile` -- that is what made the library page constant time rather than library time,
 * and `listSize`/`listRelPath` are denormalised onto `Media` precisely so it does not have
 * to. A single-row lookup has no such problem: two index probes on a known id.
 *
 * It is an inner join, so an item whose original file is gone returns nothing rather than a
 * row with null paths. `findDetail` is what serving bytes resolves through, so "the file is
 * not there" must be a not-found, never a half-populated row that fails further down.
 */
const ORIGINAL_FILE_JOIN = `
    JOIN "MediaFileLink" fl ON fl."mediaId" = m."id" AND fl."role" = 'original'
    JOIN "MediaFile" f ON f."id" = fl."fileId"
`;

/**
 * The minimum needed to decide whether a row counts.
 *
 * Counting joins nothing it does not read. The full FROM above costs four extra index probes
 * per row for artifacts the count never looks at -- 3053 ms against 2835 ms at 200k, and the
 * gap widens with the number of things the grid learns to display.
 */
/** `COUNT_FROM` from a query's own source (`QueryBuild.source`). */
const countFrom = (source: string): string => `
    FROM ${source}
    LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
`;

const COUNT_FROM = countFrom(`"Media" m`);

/**
 * The cover, and when it was made.
 *
 * A deliberate choice (`Media.coverArtifactId`) beats the generated one, which is what makes
 * "use this frame as the thumbnail" a single-row update rather than a file overwrite -- the
 * generated cover stays where it is, so reverting costs nothing and regeneration cannot
 * destroy the alternative someone picked.
 *
 * `coverGeneratedAt` exists so the served URL can carry a version. Without it the browser
 * caches the old picture under the same URL and a user who changes the cover sees no change
 * until they clear their cache, which reads as the feature being broken.
 */
const COVER_SELECTION = `
    COALESCE(chosen."relPath", generated."relPath") AS "coverPath",
    COALESCE(chosen."generatedAt", generated."generatedAt") AS "coverGeneratedAt",
    preview."relPath" AS "previewPath",
    preview."generatedAt" AS "previewGeneratedAt",
    websafe."relPath" AS "websafePath",
    websafe."height" AS "websafeHeight"
`;

interface QueryBuild {
    where: string[];
    params: Record<string, unknown>;
    /**
     * Where the rows come from: `"Media" m`, or the items a mentions filter matched or a small
     * tag is on, joined to `Media` (`MENTIONS_SOURCE`, `tagsSource`). Only a caller that asked to
     * be driven can get the others, and for it that condition is this rather than a term of
     * `where`.
     */
    source: string;
    /**
     * Which overlay the rating predicates and the rating sort read from.
     *
     * `um` — the viewer's — for everything except a shared filter its owner marked as
     * resolving against themselves, which is the only way `oum` ever appears (§6).
     */
    ratingAlias: string;
    /**
     * The group the rows come from, when `source` is its items (`groupSourceSql`): it is not
     * among `where`, and a caller deciding which joins the WHERE needs asks without it.
     */
    driven: FilterGroup | null;
    /** Whether it starts from the favorites, so their mark is not asked of each item again. */
    fromFavorites: boolean;
}

/**
 * A second personal overlay, for someone who is not the viewer.
 *
 * Joined only when a query actually asks for one, and the presence of `:overlayUserId` in the
 * bound parameters is what says so — the same signal the FTS join uses. A query with no
 * overlay therefore produces byte-for-byte the SQL it produced before this existed, which
 * matters because this is the hottest query in the app and the overlay is the rare case.
 */
/**
 * Whether this query consults a personal overlay at all.
 *
 * Two things depend on the answer. Paging has to join `UserMedia` when it does, because the
 * predicate or the sort is in that table. And an overlay for somebody else is only bound when
 * it does — an owner-relative filter that never mentions ratings would otherwise pay for a
 * join whose columns nothing reads.
 */
const readsRatingRow = (query: MediaQuery): boolean =>
    query.sort === "rating" ||
    query.favorite !== undefined ||
    query.unrated !== undefined ||
    query.minRating !== undefined ||
    // Both ends of a rating band, and this list is the reason `maxRating` could not simply be
    // added to the schema: a predicate that reads the overlay without being named here builds
    // SQL mentioning `um` with no `um` joined -- "no such column: um.rating", on a query that
    // typechecks perfectly.
    query.maxRating !== undefined ||
    // The same trap one level down: a rating, favourite or unrated rule inside a group (§14e).
    rulesIn(query.groups).some(
        (rule) => rule.t === "favorite" || rule.t === "unrated" || rule.t === "rating"
    );

/**
 * Whose marks this query asks about at all -- the row's, or a favourite tag's.
 *
 * Wider than `readsRatingRow` by `favTags`: "any of my favourite performers" is a judgement
 * of somebody's and follows a shared filter's `resolveAs` like a rating does, but it reads
 * `UserTag` rather than the `UserMedia` row, so it must not force that join while paging.
 */
const usesPersonalOverlay = (query: MediaQuery): boolean =>
    readsRatingRow(query) || groupsArePersonal(query.groups);

/**
 * Whether paging has to join `UserMedia` at all.
 *
 * Deliberately a wider question than `usesPersonalOverlay`, and the two must not be
 * conflated. That one asks *whose* ratings a predicate is about, which is what picks the
 * overlay alias; this asks whether the viewer's own row is referenced by the WHERE clause,
 * which is what decides whether the join can be dropped in favour of the cheaper
 * hidden-by-exclusion path.
 *
 * `watched` is the case that separates them: it is always the viewer's, never an overlay's,
 * and it still needs the row. Reusing `usesPersonalOverlay` here produced a query naming
 * `um."watchedAt"` with no `um` in it -- a hard SQL error rather than wrong rows, which is
 * the good outcome, but only because the filter happened to be exercised.
 */
const needsUserJoin = (query: MediaQuery): boolean =>
    readsRatingRow(query) ||
    // The viewer's own row, like `watched`, so here rather than in `readsRatingRow`.
    query.sort === "lastViewed" ||
    query.sort === "fresh" ||
    query.watched !== undefined ||
    query.notSeenFor !== undefined ||
    groupsReadUserMedia(query.groups);

/** The videos the viewer has marked a clip on. */
const CLIPPED_IDS = `(SELECT "mediaId" FROM "Clip" WHERE "userId" = :userId)`;

/** The videos they have captured a still from; the literal is what `idx_Artifact_capture_owner` needs. */
const CAPTURED_IDS = `(SELECT "mediaId" FROM "Artifact"
                        WHERE "kind" = 'capture' AND "createdByUserId" = :userId)`;

const OVERLAY_JOIN = `
    LEFT JOIN "UserMedia" oum ON oum."mediaId" = m."id" AND oum."userId" = :overlayUserId
`;

const withOverlay = (from: string, params: Record<string, unknown>): string =>
    params.overlayUserId === undefined ? from : `${from} ${OVERLAY_JOIN}`;

interface GroupContext {
    /** The overlay the rating rules read, as for the flat rating fields. */
    ratingAlias: string;
    /** Whose favourite tags `favTags` means. */
    favUser: string;
    /** The statement reads its whole matching set (`buildFilters`' `driveGroups`). */
    whole: boolean;
    /** Where the Keywords section's picks are looked for (`keywordsOnSchema`). */
    keywordsOn: MediaQuery["keywordsOn"];
}

/** The Keywords section's own group, whose picks `keywordsOn` widens. */
const isKeywordSection = (group: FilterGroup): boolean => group.facet === "tag";

/**
 * Keywords found where `keywordsOn` says (§6 "Keywords on performers and sources"): any of them,
 * or all. Looked for on carriers alone, "all" is one performer or source carrying every one;
 * anywhere, each may be found in a different place.
 */
const keywordsFoundSql = (
    ids: string[],
    match: "any" | "all",
    keywordsOn: KeywordsOn,
    name: string,
    params: Record<string, unknown>
): string => {
    if (keywordsOn === "anywhere" && match === "all") {
        return ids
            .map((id, i) => keywordsFoundSql([id], "any", keywordsOn, `${name}k${i}`, params))
            .join(" AND ");
    }

    params[`${name}ids`] = JSON.stringify(ids);

    if (keywordsOn === "anywhere") return `m."id" IN ${keywordedItemsSql(`:${name}ids`)}`;
    if (match === "all") params[`${name}n`] = new Set(ids).size;

    return `m."id" IN ${describedItemsSql(null, `:${name}ids`, match === "all" ? `:${name}n` : null)}`;
};

/**
 * Any of somebody's favourite tags of one facet, on the item (§6 "Favourite tags").
 *
 * Scoped on the tag as well as the mark: a favourite of a tag that has since gone private to
 * somebody else must not keep matching through its old row. `userParam` names whose
 * favourites; `kindParam` the facet; `mark` the heart, or the honors above it (§6 "Honors").
 */
const favoriteTagsSql = (
    kindParam: string,
    userParam: string,
    mark: "favorite" | "honored" = "favorite"
): string =>
    `EXISTS (SELECT 1 FROM "MediaTag" fmt
               JOIN "UserTag" fut ON fut."tagId" = fmt."tagId"
                    AND fut."userId" = :${userParam} AND fut."${mark}" IS NOT NULL
               JOIN "Tag" ft ON ft."id" = fmt."tagId" AND ft."kind" = :${kindParam}
                    AND (ft."ownerId" IS NULL OR ft."ownerId" = :${userParam})
              WHERE fmt."mediaId" = m."id"
                AND (fmt."userId" IS NULL OR fmt."userId" = :userId))`;

/** The mark each of the two marked-tag rules reads. */
const MARK_OF = { favTags: "favorite", honoredTags: "honored" } as const;

/**
 * One rule as a condition on `m`, its parameters bound under `name` (§14e).
 *
 * Tag rules never reach here: `groupSql` folds them into one tag condition per group, because
 * a separate `EXISTS` for each of twenty performers is twenty probes per row where one
 * `IN (...)` is one.
 */
const ruleSql = (
    rule: Exclude<FilterRule, { t: "tag" }>,
    name: string,
    params: Record<string, unknown>,
    context: GroupContext
): string => {
    switch (rule.t) {
        case "favTags":
        case "honoredTags":
            params[`${name}kind`] = rule.kind;
            params[`${name}user`] = context.favUser;

            return favoriteTagsSql(`${name}kind`, `${name}user`, MARK_OF[rule.t]);
        case "untagged":
            params[`${name}kind`] = rule.kind;

            /**
             * For a whole-set statement, the facet's assignments gathered once, as a set.
             *
             * The correlated form probes `MediaTag` by `mediaId` for every candidate: a random
             * read each once the database has been pushed out of the page cache, which on the NAS
             * it is whenever somebody is watching (§20 "A shuffle walks the table in file order").
             * As a list the planner reads the facet's tags' range of `idx_MediaTag_tagId` once
             * and tests each item against an in-memory set with a bloom filter. A page or a
             * correlated check keeps the probe: it asks about sixty items, not every one.
             */
            if (context.whole) {
                return `m."id" NOT IN (SELECT umt."mediaId" FROM "Tag" ut
                                         JOIN "MediaTag" umt ON umt."tagId" = ut."id"
                                        WHERE ut."kind" = :${name}kind
                                          AND (umt."userId" IS NULL OR umt."userId" = :userId))`;
            }

            return `NOT EXISTS (SELECT 1 FROM "MediaTag" umt
                                  JOIN "Tag" ut ON ut."id" = umt."tagId" AND ut."kind" = :${name}kind
                                 WHERE umt."mediaId" = m."id"
                                   AND (umt."userId" IS NULL OR umt."userId" = :userId))`;
        case "tagCount": {
            params[`${name}kind`] = rule.kind;

            const min = rule.min ?? 0;
            const count = `COUNT(DISTINCT cmt."tagId")`;
            const assignments = `FROM "Tag" ct
                                 JOIN "MediaTag" cmt ON cmt."tagId" = ct."id"
                                WHERE ct."kind" = :${name}kind
                                  AND (cmt."userId" IS NULL OR cmt."userId" = :userId)`;
            params[`${name}min`] = min;
            if (rule.max !== undefined) params[`${name}max`] = rule.max;

            // BETWEEN so a correlated count is evaluated once, not once per end.
            const inRange = (expression: string): string =>
                rule.max === undefined
                    ? `${expression} >= :${name}min`
                    : `${expression} BETWEEN :${name}min AND :${name}max`;

            /**
             * Whole-set: the facet's assignments counted once, grouped, as `untagged` gathers
             * them (and for the same reason). An item with no assignment has no group, so a range
             * that admits nought is asked the other way round -- not among the out-of-range.
             */
            if (context.whole) {
                if (min > 0) {
                    return `m."id" IN (SELECT cmt."mediaId" ${assignments}
                                        GROUP BY cmt."mediaId"
                                       HAVING ${inRange(count)})`;
                }

                return `m."id" NOT IN (SELECT cmt."mediaId" ${assignments}
                                        GROUP BY cmt."mediaId"
                                       HAVING NOT (${inRange(count)}))`;
            }

            return inRange(`(SELECT ${count} ${assignments} AND cmt."mediaId" = m."id")`);
        }
        case "described": {
            const ids = [...new Set(rule.ids)];
            const all = rule.match === "all";

            params[`${name}kind`] = rule.kind;
            params[`${name}ids`] = JSON.stringify(ids);
            if (all) params[`${name}count`] = ids.length;

            return `m."id" IN ${describedItemsSql(`:${name}kind`, `:${name}ids`, all ? `:${name}count` : null)}`;
        }
        case "favorite":
            return `${context.ratingAlias}."favorite" = 1`;
        case "unrated":
            return `${context.ratingAlias}."rating" IS NULL`;
        case "rating": {
            const parts: string[] = [];

            if (rule.min !== undefined) {
                parts.push(`${context.ratingAlias}."rating" >= :${name}min`);
                params[`${name}min`] = rule.min;
            }

            if (rule.max !== undefined) {
                parts.push(`${context.ratingAlias}."rating" <= :${name}max`);
                params[`${name}max`] = rule.max;
            }

            return parts.join(" AND ");
        }
        case "watched":
            // The viewer's own history, never an overlay's -- as the flat field.
            return rule.value === "yes" ? WATCHED : `NOT ${WATCHED}`;
        case "measure": {
            const { column, scale } = MEASURE_SQL[rule.measure];

            return rangeClauses(column, name, rule.min, rule.max, scale, params).join(" AND ");
        }
        case "orientation":
            return ORIENTATION_SQL[rule.value];
        case "animated":
            return ANIMATED_SQL[rule.value];
        case "kind":
            params[`${name}kind`] = rule.value;

            return `m."kind" = :${name}kind`;
        case "root":
            // Inside the accessible roots already, because that clause is ANDed on every
            // query; an id outside them simply matches nothing.
            params[`${name}root`] = rule.id;

            return `m."listRootId" = :${name}root`;
        case "nameOrigin":
            return nameOriginRuleSql(rule.value, "userId");
        case "saved": {
            // Each day's bounds in epoch milliseconds, as `SAVED_AT_MS` is: from the start of
            // `from`, to before the start of the day after `to` (UTC, as the calendar counts).
            const parts: string[] = [];

            if (rule.from !== undefined) {
                parts.push(`${SAVED_AT_MS} >= unixepoch(:${name}from) * 1000`);
                params[`${name}from`] = rule.from;
            }

            if (rule.to !== undefined) {
                parts.push(`${SAVED_AT_MS} < unixepoch(date(:${name}to, '+1 day')) * 1000`);
                params[`${name}to`] = rule.to;
            }

            return parts.join(" AND ");
        }
    }
};

/**
 * A group as one parenthesised condition (§14e).
 *
 * `none` is `NOT (a OR b)` with each rule coalesced to false first. SQL's NULL would otherwise
 * leak through the NOT: "none of: at least four stars" asks `NOT (rating >= 4)`, which is NULL
 * for an unrated item, and NULL is not true -- so every unrated item would vanish from a filter
 * that, read aloud, plainly includes them.
 */
const groupSql = (
    group: FilterGroup,
    name: string,
    params: Record<string, unknown>,
    context: GroupContext
): string => {
    const conditions: string[] = [];
    const tagPlaceholders: string[] = [];
    const widened = isKeywordSection(group) ? context.keywordsOn : undefined;
    const keywords: string[] = [];

    group.rules.forEach((rule, index) => {
        if (rule.t === "tag" && widened) {
            keywords.push(rule.id);
        } else if (rule.t === "tag") {
            const placeholder = `${name}t${index}`;

            params[placeholder] = rule.id;
            tagPlaceholders.push(`:${placeholder}`);
        } else {
            conditions.push(`(${ruleSql(rule, `${name}r${index}`, params, context)})`);
        }
    });

    if (keywords.length > 0 && widened) {
        const match = group.match === "all" ? "all" : "any";

        conditions.unshift(`(${keywordsFoundSql(keywords, match, widened, name, params)})`);
    }

    if (tagPlaceholders.length > 0) {
        if (group.match === "all") {
            params[`${name}tagCount`] = tagPlaceholders.length;
            conditions.unshift(allTagsSql(tagPlaceholders, `${name}tagCount`));
        } else {
            conditions.unshift(anyTagSql(tagPlaceholders));
        }
    }

    if (group.match === "all") {
        return `(${conditions.join(" AND ")})`;
    }

    if (group.match === "any") {
        return `(${conditions.join(" OR ")})`;
    }

    return `NOT (${conditions.map((condition) => `coalesce(${condition}, 0)`).join(" OR ")})`;
};

/**
 * The rules a group can be driven from: each names its items through an index of its own.
 *
 * A tag's assignments (`idx_MediaTag_tagId`), somebody's favourite tags' assignments (from
 * `UserTag`), their rated items (`idx_UserMedia_rating`) and their favourites
 * (`idx_UserMedia_favorite`). The rest cannot be: `unrated` and `untagged` are absences, and
 * `watched`, the measures and the item's own facts have no index that lists the items they hold.
 */
type SourceRule = Extract<
    FilterRule,
    { t: "tag" | "favTags" | "honoredTags" | "favorite" | "rating" }
>;

const isSourceRule = (rule: FilterRule): rule is SourceRule =>
    rule.t === "tag" ||
    rule.t === "favTags" ||
    rule.t === "honoredTags" ||
    rule.t === "favorite" ||
    rule.t === "rating";

/**
 * A group's rules, when a whole-set statement may start from its items rather than walk the
 * library (`groupSourceSql`); null when it may not. An "any of" made only of rules with a source
 * can, and so can a single such rule, which means the same whatever the group's match says --
 * except "none of", whose items are the ones the source does not name.
 */
const sourceRulesOf = (group: FilterGroup): SourceRule[] | null => {
    const sources = group.rules.filter(isSourceRule);
    const drivable =
        sources.length === group.rules.length &&
        (group.match === "any" || (group.match === "all" && sources.length === 1));

    return drivable ? sources : null;
};

/**
 * A group's items, gathered from its rules' sources, as the start of the statement (§20 "The
 * disk, not the CPU").
 *
 * The "any of" a saved filter is most often made of -- my favourite performers, four stars and
 * up, my favourites -- was a condition on every item: a walk of the kind's index with, for each
 * item, a probe of the viewer's overlay and a correlated `EXISTS` over all of their favourite
 * tags. On the production replica that was 688 pages and 357 ms of CPU for the videos alone, and
 * 452 pages more for the images. Asked from the other side, each rule names its items from an
 * index -- a few pages each -- and their `UNION` is the group exactly, one row per item; the
 * matching set is then one probe per item into `idx_Media_listable_id_kind_root`, which carries
 * everything a kept order, a count or a shuffled page reads. 508 pages for both kinds at once,
 * 5-10 ms warm.
 *
 * Each branch is its rule's condition turned round, with the same scoping, so the union holds
 * exactly the items the group's condition admits and the group is not tested again:
 *
 * - a tag rule: the item's assignments of it that the viewer can see, as `anyTagSql`;
 * - `favTags`: assignments the viewer can see of a tag `favUser` marked favourite, of the facet,
 *   that is not somebody else's private tag -- `favoriteTagsSql` from the tag's end;
 *   `honoredTags` the same, of those they honored;
 * - `rating` and `favorite`: `rater`'s overlay rows, which is whoever the group's rating rules
 *   read (the viewer, or a shared filter's owner). An item with no row has neither, as the left
 *   join said.
 *
 * Everything else the query asks -- listable, the libraries, hidden, kind, every other group and
 * field -- stays in its WHERE and is asked of each item the union names. The `CROSS JOIN` keeps
 * the union first (SQLite never reorders one); `INDEXED BY` and the caller's `kind IN` term are
 * what make the index usable, since it is partial on that term and the planner, with no
 * statistics, otherwise probes the primary key and reads every row (1,391 pages, not 508). The
 * favourites branch names its index because the planner ties it with `idx_UserMedia_rating` on
 * `userId` and takes that one, which reads every overlay row the rater has (198 pages, not 3).
 */
const groupSourceSql = (
    rules: SourceRule[],
    name: string,
    params: Record<string, unknown>,
    context: { favUser: string; rater: string; keywordsOn: MediaQuery["keywordsOn"] }
): string => {
    const sources: string[] = [];
    const tagPlaceholders: string[] = [];
    const rater = `:${name}rater`;

    rules.forEach((rule, index) => {
        const ruleName = `${name}r${index}`;

        switch (rule.t) {
            case "tag":
                params[ruleName] = rule.id;
                tagPlaceholders.push(`:${ruleName}`);
                break;
            case "favTags":
            case "honoredTags":
                params[`${ruleName}kind`] = rule.kind;
                params[`${ruleName}user`] = context.favUser;
                sources.push(
                    `fmt."mediaId" AS "mediaId" FROM "UserTag" fut
                       JOIN "Tag" ft ON ft."id" = fut."tagId" AND ft."kind" = :${ruleName}kind
                            AND (ft."ownerId" IS NULL OR ft."ownerId" = :${ruleName}user)
                       JOIN "MediaTag" fmt ON fmt."tagId" = fut."tagId"
                            AND (fmt."userId" IS NULL OR fmt."userId" = :userId)
                      WHERE fut."userId" = :${ruleName}user AND fut."${MARK_OF[rule.t]}" IS NOT NULL`
                );
                break;
            case "favorite":
                params[`${name}rater`] = context.rater;
                sources.push(
                    `"mediaId" AS "mediaId"
                       FROM "UserMedia" INDEXED BY "idx_UserMedia_favorite"
                      WHERE "userId" = ${rater} AND "favorite" IS NOT NULL AND "favorite" = 1`
                );
                break;
            case "rating": {
                const bounds: string[] = [];

                if (rule.min !== undefined) {
                    bounds.push(`"rating" >= :${ruleName}min`);
                    params[`${ruleName}min`] = rule.min;
                }

                if (rule.max !== undefined) {
                    bounds.push(`"rating" <= :${ruleName}max`);
                    params[`${ruleName}max`] = rule.max;
                }

                params[`${name}rater`] = context.rater;
                sources.push(
                    `"mediaId" AS "mediaId" FROM "UserMedia"
                      WHERE "userId" = ${rater} AND ${bounds.join(" AND ")}`
                );
                break;
            }
        }
    });

    // The Keywords section's picks, looked for on performers and sources as well, or only there.
    if (tagPlaceholders.length > 0 && context.keywordsOn) {
        params[`${name}ids`] = JSON.stringify(
            rules.flatMap((rule) => (rule.t === "tag" ? [rule.id] : []))
        );
        sources.push(`"mediaId" AS "mediaId" FROM ${describedItemsSql(null, `:${name}ids`, null)}`);
    }

    if (tagPlaceholders.length > 0 && context.keywordsOn !== "carriers") {
        sources.unshift(
            `"mediaId" AS "mediaId" FROM "MediaTag"
              WHERE "tagId" IN (${tagPlaceholders.join(", ")})
                AND ("userId" IS NULL OR "userId" = :userId)`
        );
    }

    // `UNION` makes one row per item however many rules name it. A lone rule needs `DISTINCT`
    // for the same: an item can carry two of the tags, or two of somebody's favourites.
    const select = sources.length === 1 ? "SELECT DISTINCT" : "SELECT";

    return `(${sources.map((body) => `${select} ${body}`).join(" UNION ")}) hit
        CROSS JOIN "Media" m INDEXED BY "idx_Media_listable_id_kind_root" ON m."id" = hit."mediaId"`;
};

/**
 * "A browser cannot play the original" as SQL, for the transcode sweep and the playback check (§8).
 *
 * `assessPlayback` is the verdict and this is a translation of it, built from the same lists
 * (`PLAYBACK_RULES`) so that widening one widens the other. Its edges -- a container named in a
 * comma list, MPEG-TS playing only with the streams its segments carry, an unknown profile or
 * pixel format counting as playable -- are where the two could drift, and
 * `playbackFilter.test.ts` asks both about each.
 * The lists are fixed words, never input, so they are written into the statement as literals.
 */
/**
 * Items a handle is read on (`MediaQuery.handle`): exactly the items of its New names proposal,
 * found the same way -- the room's readings shaped like an address, grouped by handle in
 * `itemsReadingHandle` -- rather than an approximation in SQL that a short handle would widen.
 */
const handleSql = (handle: string, rootIds: string[], params: Record<string, unknown>): string => {
    params.handleIds = JSON.stringify(
        itemsReadingHandle(nameProposalRepo.handleFindings(rootIds), handle)
    );

    return `m."id" IN (SELECT value FROM json_each(:handleIds))`;
};

const playbackBlockedSql = (): string => {
    const norm = (column: string) => `nullif(lower(trim(m."${column}")), '')`;
    const list = (values: Iterable<string>) =>
        [...values].map((value) => `'${value.replace(/'/g, "''")}'`).join(", ");
    // ffprobe's comma list, spaces dropped and commas at both ends, so a name is `,name,`.
    const containers = `(',' || replace(lower(m."container"), ' ', '') || ',')`;
    const named = (name: string) => `instr(${containers}, ',${name},') > 0`;
    const anyNamed = (names: Iterable<string>) => [...names].map(named).join(" OR ");
    const optional = (column: string, values: Iterable<string>) =>
        `(${norm(column)} IS NULL OR ${norm(column)} IN (${list(values)}))`;
    // Segments carry only some streams, so an MPEG-TS file plays only when they are what it holds.
    const segmentable = `(coalesce(${norm("codec")} IN (${list(
        PLAYBACK_RULES.segmentedVideoCodecs
    )}), 0) AND ${optional("audioCodec", PLAYBACK_RULES.segmentedAudioCodecs)})`;
    const container = `CASE
        WHEN ${norm("container")} IS NULL THEN 0
        WHEN ${anyNamed(PLAYBACK_RULES.containers)} THEN 1
        WHEN ${anyNamed(PLAYBACK_RULES.segmentedContainers)} THEN ${segmentable}
        ELSE 0
    END`;
    const video = `coalesce(${norm("codec")} IN (${list(PLAYBACK_RULES.videoCodecs)}), 0)`;
    const profile = `(coalesce(${norm("codec")}, '') <> 'h264' OR ${optional(
        "videoProfile",
        PLAYBACK_RULES.h264Profiles
    )})`;
    const playable = [
        container,
        video,
        profile,
        optional("pixFmt", PLAYBACK_RULES.pixFmts),
        optional("audioCodec", PLAYBACK_RULES.audioCodecs),
    ];

    return `(m."kind" = 'video' AND m."probedAt" IS NOT NULL
        AND NOT (${playable.map((condition) => `(${condition})`).join(" AND ")}))`;
};

export interface PlaybackBlockedRow {
    id: string;
    title: string | null;
    relPath: string;
    durationMs: number | null;
    container: string | null;
    codec: string | null;
    videoProfile: string | null;
    pixFmt: string | null;
    audioCodec: string | null;
    probedAt: string | null;
}

/**
 * Every listable video a browser is said not to play, in the given roots, for the playback
 * check (§8). Ordered by id so each device that asks is given the same samples.
 */
export const listPlaybackBlocked = (rootIds: string[], limit = 5_000): PlaybackBlockedRow[] => {
    if (rootIds.length === 0) {
        return [];
    }

    const roots = Object.fromEntries(rootIds.map((id, i) => [`root${i}`, id]));

    return db
        .prepare(
            `SELECT m."id", m."title", f."relPath", m."durationMs", m."container", m."codec",
                    m."videoProfile", m."pixFmt", m."audioCodec", m."probedAt"
               FROM "Media" m
               JOIN "MediaFileLink" fl ON fl."mediaId" = m."id" AND fl."role" = 'original'
               JOIN "MediaFile" f ON f."id" = fl."fileId"
              WHERE m."listable" = 1
                AND m."listRootId" IN (${Object.keys(roots)
                    .map((key) => `:${key}`)
                    .join(", ")})
                AND ${playbackBlockedSql()}
              ORDER BY m."id"
              LIMIT :limit`
        )
        .all({ ...roots, limit }) as PlaybackBlockedRow[];
};

/**
 * Whose personal overlay the rating predicates should read.
 *
 * `overlayUserId` is deliberately a parameter rather than a field on `MediaQuery`: the query
 * travels in URLs, and a client that could name the account whose ratings to filter by would
 * be able to read any other account's ratings one probe at a time. It can only be supplied by
 * a service that has already decided the viewer is allowed to see that person's judgements —
 * which today means exactly one thing, a filter its owner chose to share that way.
 */
const buildFilters = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    overlayUserId?: string,
    /**
     * Whether a short mentions match, or a small tag's items, may become the query's starting
     * point (`MENTIONS_SOURCE`, `tagsSource`).
     * Only for a statement that walks its own matching set -- a count, a page, a list of ids.
     * Never inside a correlated `EXISTS` (the facet counts), where the item is already pinned
     * and a join from the matches would replay them once per assignment.
     *
     * `driveGroups` lets an "any of" group of indexed sources be the starting point as well
     * (`groupSourceSql`). Only for a statement that reads its *whole* matching set -- a kept
     * order, a count, a shuffled page: a page in an indexed order stops walking when it is full,
     * and starting from the group would gather and sort every item of it first.
     */
    options: { drive?: boolean; driveGroups?: boolean } = {}
): QueryBuild => {
    /**
     * An overlay identical to the viewer's is not an overlay.
     *
     * The owner opening their own shared filter takes this path, and it has to produce the
     * ordinary query rather than a self-join that says the same thing more slowly.
     */
    const overlay =
        overlayUserId && overlayUserId !== userId && usesPersonalOverlay(query)
            ? overlayUserId
            : undefined;
    const ratingAlias = overlay ? "oum" : "um";
    // `listable` is the denormalised "active, classified as media, has an original file".
    // It is also the partial index's predicate, so naming it here is what lets the planner
    // choose that index at all.
    const where: string[] = [`m."listable" = 1`];
    const params: Record<string, unknown> = { userId };

    if (overlay) {
        params.overlayUserId = overlay;
    }

    /**
     * Hidden is always the *viewer's*, never the overlay's.
     *
     * Hiding an item is a standing instruction to the app — "do not show me this" — rather
     * than a predicate anyone wrote into a filter. Resolving it against the filter's owner
     * would resurface items this viewer had deliberately put away, which is the one thing
     * hiding exists to prevent.
     */
    where.push(`um."hidden" IS NULL`);

    /**
     * Watched is always the viewer's too, and for the same reason.
     *
     * It reads `um` rather than `ratingAlias`: what somebody has watched is their own
     * history rather than a judgement about the item, so resolving it against a shared
     * filter's owner would answer a question nobody asked and disclose one they did not
     * offer. "Dad's five stars that I have not seen" is the viewer's `unwatched` on top of
     * Dad's filter, exactly as §6 reads the equivalent request about ratings.
     */
    if (query.watched === "yes") {
        where.push(WATCHED);
    } else if (query.watched === "no") {
        where.push(`NOT ${WATCHED}`);
    } else if (query.watched === "never") {
        where.push(NEVER_OPENED);
    } else if (query.watched === "started") {
        where.push(STARTED);
    }

    /**
     * One of the viewer's pours (§14j). Somebody else's id matches nothing.
     */
    if (query.pour !== undefined) {
        where.push(
            `m."id" IN (SELECT json_extract(j."value", '$.mediaId')
                          FROM "Pour" p, json_each(p."itemsJson") j
                         WHERE p."userId" = :userId AND p."id" = :pourId)`
        );
        params.pourId = query.pour;
    } else if (query.sort === "pour") {
        // Ordered by a pour without one: every row ties, and the order is the tiebreak's.
        params.pourId = null;
    }

    // What Clearing out would send now (§10j), by the pile's own definition. The viewer's own
    // pile, as a pour is: `userId` here is always the viewer, never a shared filter's owner.
    if (query.clearOut !== undefined) {
        where.push(`m."id" IN ${PILE_GOES_IDS}`);
        Object.assign(params, pileParams(rootIds, clearOutSwitchesOf(query.clearOut)));
    }

    // The viewer's history too (§14j). Never viewed counts as not seen.
    if (query.notSeenFor !== undefined) {
        where.push(
            `(um."lastViewedAt" IS NULL OR um."lastViewedAt" < datetime('now', '-' || :notSeenFor || ' days'))`
        );
        params.notSeenFor = query.notSeenFor;
    }

    /**
     * Review passes likewise (§14d): one viewer's decisions, never a shared filter owner's.
     *
     * Against the mark's primary key, and scoped to the viewer through the pass, so a pass id
     * that is not theirs -- in somebody else's shared view -- has marked nothing for them:
     * "reviewed for" it matches nothing and "not yet" everything. No `UserMedia` row is read.
     */
    const reviewMark = (param: string): string =>
        `EXISTS (SELECT 1 FROM "ReviewMark" rm JOIN "ReviewPass" rp ON rp."id" = rm."passId"
                  WHERE rm."passId" = :${param} AND rm."mediaId" = m."id"
                    AND rp."ownerId" = :userId)`;

    (query.reviewedFor ?? []).forEach((passId, i) => {
        params[`reviewedFor${i}`] = passId;
        where.push(reviewMark(`reviewedFor${i}`));
    });
    (query.notReviewedFor ?? []).forEach((passId, i) => {
        params[`notReviewedFor${i}`] = passId;
        where.push(`NOT ${reviewMark(`notReviewedFor${i}`)}`);
    });

    /**
     * Your clips on it, or your stills from it (§14e). Gathered from the viewer's own rows, a few
     * hundred through an index, rather than probed for on every item: "no" is most of the library.
     */
    for (const [asked, ids] of [
        [query.hasClips, CLIPPED_IDS],
        [query.hasStills, CAPTURED_IDS],
    ] as const) {
        if (asked === undefined) continue;

        where.push(`m."id" ${asked === "yes" ? "IN" : "NOT IN"} ${ids}`);

        // Only a video can have either, so a photo does not answer "no".
        if (query.kind !== "video") where.push(`m."kind" = 'video'`);
    }

    if (rootIds.length === 0) {
        // No accessible roots must return nothing, not everything.
        where.push("1 = 0");
    } else {
        where.push(`m."listRootId" IN (${rootIds.map((_, i) => `:root${i}`).join(", ")})`);
        rootIds.forEach((id, i) => {
            params[`root${i}`] = id;
        });
    }

    if (query.kind) {
        where.push(`m."kind" = :kind`);
        params.kind = query.kind;
    }

    if (query.rootId) {
        where.push(`m."listRootId" = :rootId`);
        params.rootId = query.rootId;
    }

    if (query.handle !== undefined) {
        where.push(handleSql(query.handle, rootIds, params));
    }

    /**
     * Text search, via FTS5 (§5c).
     *
     * This replaced a `LIKE '%term%'` over title and path, which could not use an index at
     * all: every search read every row, and it matched only literal substrings, so "jane
     * doe" missed "Doe, Jane" and a typo returned nothing rather than something close.
     *
     * When the sort is by relevance the match arrives as a join instead, because the score
     * has to come back with the row -- `appendRelevanceJoin` below owns that half. Both use
     * the same `:match` parameter, so it is bound here either way.
     */
    const match = query.search ? searchRepo.matchExpression(query.search) : null;

    if (match) {
        params.match = match;

        /**
         * Each word, matched in the document or among the viewer's own tags (§5c "One search
         * across what you can see"), and each excluded word the same way. Scoped to `:userId`,
         * which is already bound on every path through here and comes from the session rather
         * than the query.
         */
        const terms = searchTerms(query.search ?? "");

        terms.included.forEach((term, index) => {
            params[`mw${index}`] = term.fts;
            params[`pt${index}`] = term.patterns.words;
            params[`ps${index}`] = term.patterns.squashed;
        });
        terms.excluded.forEach((term, index) => {
            params[`mx${index}`] = term.fts;
            params[`px${index}`] = term.patterns.words;
            params[`pxs${index}`] = term.patterns.squashed;
        });

        /**
         * Pushed for every sort, relevance included.
         *
         * It used to be skipped when ordering by relevance, because the inner join did the
         * filtering as a side effect. The join is a LEFT JOIN now -- an item found only by a
         * private tag has no document score, and an inner join would drop it from
         * relevance-sorted results alone -- so the WHERE is what narrows, in one place, for
         * every order.
         */
        where.push(
            searchRepo.matchFilterSql(terms.included.length, terms.excluded.length, query.searchIn)
        );
    } else if (query.search) {
        // The search was all punctuation, so it has no tokens to match. Returning the
        // unfiltered library would look like the search box had been ignored.
        where.push("1 = 0");
    }

    /**
     * Items whose text names a tag (§5d "Find untagged").
     *
     * A tag this viewer cannot see, or one whose names are all punctuation, matches nothing
     * rather than everything: the filter asked a question, and the unfiltered library is not
     * its answer.
     */
    let source = `"Media" m`;

    if (query.mentions) {
        /**
         * The items whose own text names the tag, as the one name matcher found them (§5b "One
         * rule for names"): a stored fact, kept fresh by the worker, rather than an FTS query over
         * the tag's names — which also matched other tags' names in the document and missed a
         * name glued inside a longer word until the item was next reindexed.
         *
         * Somebody else's private tag names nothing for this viewer.
         */
        const tag = tagRepo.findById(query.mentions);

        if (!tag || (tag.ownerId !== null && tag.ownerId !== userId)) {
            where.push("1 = 0");
        } else {
            params.mentions = query.mentions;

            if (options.drive && drivesFromMatches(mentionRepo.countMentioned(query.mentions))) {
                source = MENTIONS_SOURCE;
            } else {
                where.push(mentionRepo.MENTION_FILTER_SQL);
            }
        }
    }

    /**
     * Tags, ANDed.
     *
     * Selecting two performers means items with both, not either. OR semantics would make
     * every extra selection *widen* the results, which reads as the filter being broken --
     * and it is the wrong question anyway: nobody narrows a library by adding alternatives.
     */
    const { keywordsOn } = query;
    // The flat lists hold every facet's picks, and only a keyword can be on a performer.
    const keywords = keywordsOn
        ? keywordsAmong([...(query.tags ?? []), ...(query.notTags ?? [])])
        : new Set<string>();
    const ownTags = (query.tags ?? []).filter((id) => !keywords.has(id));
    const foundTags = (query.tags ?? []).filter((id) => keywords.has(id));

    if (ownTags.length > 0) {
        const placeholders = ownTags.map((_, i) => `:tag${i}`);

        if (options.drive && source === `"Media" m` && drivesFromTags(ownTags, userId)) {
            source = tagsSource(placeholders, "tagCount");
        } else {
            where.push(allTagsSql(placeholders, "tagCount"));
        }

        ownTags.forEach((tagId, i) => {
            params[`tag${i}`] = tagId;
        });
        params.tagCount = ownTags.length;
    }

    if (keywordsOn && foundTags.length > 0) {
        where.push(keywordsFoundSql(foundTags, "all", keywordsOn, "with", params));
    }

    /**
     * Without any of these: the filter panel's excluded chips (§14e).
     *
     * `NOT EXISTS` over the item's own assignments, in either system the viewer can see -- an
     * exclusion of a private tag of theirs works, and somebody else's private tag can exclude
     * nothing because none of its assignments are visible here.
     */
    const ownNotTags = (query.notTags ?? []).filter((id) => !keywords.has(id));
    const foundNotTags = (query.notTags ?? []).filter((id) => keywords.has(id));

    if (keywordsOn && foundNotTags.length > 0) {
        where.push(`NOT (${keywordsFoundSql(foundNotTags, "any", keywordsOn, "without", params)})`);
    }

    if (ownNotTags.length > 0) {
        const placeholders = ownNotTags.map((id, i) => {
            params[`notTag${i}`] = id;

            return `:notTag${i}`;
        });

        where.push(`NOT ${anyTagSql(placeholders)}`);
    }

    /**
     * Any, all or none of a list of rules, each group one more ANDed condition (§14e).
     *
     * `favUser` is whose favourites "any of my favourite performers" means: the overlay's when
     * a shared filter resolves against its owner, exactly as its ratings do, else the viewer's.
     */
    const favUser = overlay ?? userId;
    let driven: FilterGroup | null = null;

    (query.groups ?? []).forEach((group, index) => {
        const sources =
            options.driveGroups && driven === null && source === `"Media" m`
                ? sourceRulesOf(group)
                : null;

        if (sources === null) {
            where.push(
                groupSql(group, `g${index}`, params, {
                    ratingAlias,
                    favUser,
                    whole: options.driveGroups === true,
                    keywordsOn,
                })
            );
            return;
        }

        // The group's own items are the rows, so it is not asked again of each of them; the
        // `kind IN` term is always true and is what lets the source's index be used at all.
        driven = group;
        source = groupSourceSql(sources, `g${index}`, params, {
            favUser,
            rater: overlay ?? userId,
            keywordsOn: isKeywordSection(group) ? keywordsOn : undefined,
        });
        where.push(`m."kind" IN ('image', 'video')`);
    });

    /**
     * Your favorites are few and have an index, so they are where the query starts. Left to
     * itself the planner takes `idx_UserMedia_rating` and reads every overlay row the rater has:
     * 4,400 of them to find 95 (§20 "Opening items, and walking your favorites").
     */
    const fromFavorites =
        options.drive === true && query.favorite === "yes" && source === `"Media" m`;

    // Both ways (§14e). The overlay is LEFT JOINed, so no row at all is "not favourite" and
    // "unrated" -- the same absence the NULL columns mean.
    if (fromFavorites) {
        source = groupSourceSql([{ t: "favorite" }], "fav", params, {
            favUser,
            rater: favUser,
            keywordsOn: undefined,
        });
        where.push(`m."kind" IN ('image', 'video')`);
    } else if (query.favorite === "yes") {
        where.push(`${ratingAlias}."favorite" = 1`);
    } else if (query.favorite === "no") {
        where.push(`${ratingAlias}."favorite" IS NULL`);
    }

    if (query.unrated === "yes") {
        where.push(`${ratingAlias}."rating" IS NULL`);
    } else if (query.unrated === "no") {
        where.push(`${ratingAlias}."rating" IS NOT NULL`);
    }

    if (query.minRating !== undefined) {
        where.push(`${ratingAlias}."rating" >= :minRating`);
        params.minRating = query.minRating;
    }

    if (query.maxRating !== undefined) {
        where.push(`${ratingAlias}."rating" <= :maxRating`);
        params.maxRating = query.maxRating;
    }

    appendMeasureFilters(query, where, params);
    appendDateFilters(query, where, params);

    if (options.driveGroups && source === `"Media" m` && rowFacts(query, driven).size >= 2) {
        source = `"Media" m NOT INDEXED`;
    }

    return { where, params, ratingAlias, source, driven, fromFavorites };
};

/**
 * The item's own facts a query tests -- its measures, orientation, animation, playback, dates --
 * each named once however many rules ask about it (`buildFilters`).
 *
 * Each fact has at most an index of its own, so a whole-set statement testing two reads the row
 * of every candidate the first one's index names, and reads them in that index's order: by `id`,
 * a random UUID, so one random page each. Warm that is nothing (11 ms for landscape 1080p and up on
 * the production library); cold, with video streaming having pushed the database out of the page
 * cache, it was 4-8 s for the same statement -- ~1,400 random reads of a 5.6 MB table. Read in
 * the table's own order instead, the pages come as contiguously as the file has them, which a
 * fragmented file limits (§20 "A shuffle walks the table in file order"): 1.2 s for the first cold
 * walk after this. One fact alone keeps its index, which answers it without the row.
 */
const rowFacts = (query: MediaQuery, driven: FilterGroup | null): Set<string> => {
    const facts = new Set<string>();

    for (const flat of FLAT_MEASURES) {
        if (query[flat.min] !== undefined || query[flat.max] !== undefined) {
            facts.add(flat.measure);
        }
    }

    for (const { column, from, to } of DATE_FILTERS) {
        if (query[from] || query[to]) facts.add(column);
    }

    if (query.orientation || query.fits) facts.add("orientation");
    if (query.animated) facts.add("animated");

    for (const group of query.groups ?? []) {
        if (group === driven) continue;

        for (const rule of group.rules) {
            if (rule.t === "measure") facts.add(rule.measure);
            if (rule.t === "orientation") facts.add("orientation");
            if (rule.t === "animated") facts.add("animated");
        }
    }

    return facts;
};

/**
 * The items a mentions filter matched, joined to `Media` -- the query driven from the matches.
 *
 * Written as a filter, `m."id" IN (matches)`, the planner (no statistics) starts from `Media`:
 * it walks every listable item of the kind in `idx_Media_list_kind_addedAt` and probes each
 * against the list. That walk is the library -- 156 pages for the images on the production
 * replica, 270 for the videos, ~2,500 at 200k -- for a tag whose name appears in a few dozen
 * files. From the matches it is one probe per match. `CROSS JOIN` because SQLite never
 * reorders one; one row per item because the matches have one per item.
 */
const MENTIONS_SOURCE = `(${mentionRepo.MENTIONED_IDS_SQL}) hit
    CROSS JOIN "Media" m ON m."id" = hit."mediaId"`;

/**
 * Up to how many matches a mentions query starts from the matches rather than from `Media`.
 *
 * Each match costs about a page from the matches' side -- its `Media` row, at random -- and the
 * walk from `Media`'s side costs about a page per thirty listable items of a kind, whatever
 * matched. So the matches win while they number fewer than the walk's pages: a kind is roughly
 * half the library, hence the library's size over sixty. `max(rowid)` stands in for the size
 * because it is a descent to one leaf where `count(*)` is a walk; it can only overstate (rowids
 * freed below the top are not reused), which tips a borderline query toward the matches. Wrong in
 * either direction, the cost is bounded by the other plan's.
 *
 * Measured on the production replica (13k items), images: a tag mentioned in 76 files, 205
 * pages from `Media` and 120 from the matches; one mentioned in 638, 263 against 389 -- so that
 * one stays a walk.
 */
const MATCHES_PER_WALKED_PAGE = 60;
const MIN_DRIVING_MATCHES = 100;

const mostDrivingMatches = (): number =>
    Math.max(MIN_DRIVING_MATCHES, Math.floor(newestRowid() / MATCHES_PER_WALKED_PAGE));

const drivesFromMatches = (matches: number): boolean => matches <= mostDrivingMatches();

/**
 * The items carrying every one of some tags, joined to `Media` -- `MENTIONS_SOURCE` for tags, and
 * for its reason (§20 "A small tag starts from its own items").
 *
 * As a filter, a tag on a dozen items was still a walk of the whole sort's index, and each sort
 * walks another: a tag's page asked for five, and the resolution one, which nothing else keeps in
 * memory, took 3 s at the median on the NAS. From the tag, every sort reads the same few items.
 */
const tagsSource = (placeholders: string[], countParam: string): string =>
    `(${allTagsIdsSql(placeholders, countParam)}) hit
    CROSS JOIN "Media" m ON m."id" = hit."mediaId"`;

/**
 * Whether a tag filter starts from its items: when any one of the tags is on few enough, since
 * the items carrying them all are no more than those. Each count stops one past the limit, so a
 * tag on half the library costs no more to ask about than a small one.
 */
const drivesFromTags = (tagIds: string[], userId: string): boolean => {
    const most = mostDrivingMatches();
    const carried = db
        .prepare(
            `SELECT count(*) FROM (
                 SELECT 1 FROM "MediaTag"
                  WHERE "tagId" = :tagId AND ("userId" IS NULL OR "userId" = :userId)
                  LIMIT :cap)`
        )
        .pluck();

    return tagIds.some(
        (tagId) => (carried.get({ tagId, userId, cap: most + 1 }) as number) <= most
    );
};

/**
 * A half-open range over one column (§14e).
 *
 * `>= min` and `< max`, never `<=` on the upper bound. The bands in `ranges.ts` are adjacent
 * — 720p ends exactly where 1080p begins — so an inclusive maximum would count a
 * 1080-pixel-high video under both, and the two filters that are supposed to be alternatives
 * would overlap. One helper rather than a pair of pushes at each of five call sites, because
 * that is five chances to type `<=` once.
 *
 * `scale` converts the URL's unit to the column's. The query speaks seconds, kbps and
 * megabytes because those are what a person can read in an address bar; the columns hold
 * milliseconds, bits per second and bytes.
 *
 * **NULL fails both comparisons, and that is the intended answer.** An image has no duration,
 * so it is not "between one and five minutes" — it is not a candidate for the question at
 * all. The filter panel says so by only offering a duration filter where it can mean
 * something, rather than by having the SQL pretend an absent value is zero.
 */
const rangeClauses = (
    column: string,
    name: string,
    min: number | undefined,
    max: number | undefined,
    scale: number,
    params: Record<string, unknown>
): string[] => {
    const clauses: string[] = [];

    if (min !== undefined) {
        clauses.push(`${column} >= :min${name}`);
        params[`min${name}`] = min * scale;
    }

    if (max !== undefined) {
        clauses.push(`${column} < :max${name}`);
        params[`max${name}`] = max * scale;
    }

    return clauses;
};

/**
 * Each measure's column and the factor from the URL's unit to the column's (§14e).
 *
 * One table for the filter panel's bounds and for a group's measure rules, so the two cannot
 * disagree about what "1080p" or "twenty minutes" means.
 *
 * Resolution is the shorter side, not the height. `MIN` over the two columns rather than
 * `m."height"`, so an upright phone video at 1080×1920 is 1080p like the landscape frame it is
 * a rotation of. Reading height alone promoted every portrait item by a tier or two, which is
 * wrong in the direction nobody checks: the item appears under a filter it does not deserve
 * rather than vanishing from one it does. An expression, so no index serves it; that is
 * affordable because `listable` and the root clause have already narrowed the candidates.
 *
 * Size is `listSize`, the denormalised size of the original file already on Media -- so it
 * needs no join, and stays usable by the count and the facet queries unchanged.
 */
const MEASURE_SQL: Record<FilterMeasure, { column: string; scale: number }> = {
    durationSec: { column: `m."durationMs"`, scale: 1_000 },
    bitrateKbps: { column: `m."bitrate"`, scale: 1_000 },
    fps: { column: `m."fps"`, scale: 1 },
    resolution: { column: `MIN(m."width", m."height")`, scale: 1 },
    sizeMb: { column: `m."listSize"`, scale: 1_024 * 1_024 },
};

/**
 * Orientation, read from the generated column `Media.orientation` (§14e).
 *
 * It used to be compared here from the two sides, and deliberately had no column: a third fact
 * kept in step with two already there would be a third thing to get wrong on every re-probe. A
 * *generated* column answers that -- SQLite computes it from `width` and `height` and nothing
 * writes it, so it cannot disagree with them -- and it gives the planner what a comparison could
 * not, an index (`idx_Media_list_orientation`). Comparing the sides read every candidate's row:
 * a portrait shuffle of the videos on the production replica was 1,429 pages, against 275 for the
 * same walk with no orientation (§20 "The disk, not the CPU").
 *
 * The column's definition is the comparisons this replaced, so both sides must still be present:
 * an item that was never probed has no orientation rather than a square one, and is NULL here.
 */
const ORIENTATION_SQL: Record<"landscape" | "portrait" | "square", string> = {
    landscape: `m."orientation" = 'landscape'`,
    portrait: `m."orientation" = 'portrait'`,
    square: `m."orientation" = 'square'`,
};

/** A screen held this way up (§14h): its own orientation and square, on the same index. */
const FITS_SQL: Record<"landscape" | "portrait", string> = {
    landscape: `m."orientation" IN ('landscape', 'square')`,
    portrait: `m."orientation" IN ('portrait', 'square')`,
};

/**
 * Animated stills, and only stills.
 *
 * The `kind` clause is not redundant. `isAnimated` is 1 or NULL on every row including videos,
 * so "not animated" without it would match the entire video collection -- and "stills only"
 * returning every film in the library is the kind of wrong that reads as the filter having
 * been ignored.
 */
const ANIMATED_SQL: Record<"yes" | "no", string> = {
    yes: `m."kind" = 'image' AND m."isAnimated" = 1`,
    no: `m."kind" = 'image' AND m."isAnimated" IS NULL`,
};

/** The flat bounds, as `?minDurationSec=` and friends spell them. */
const FLAT_MEASURES: {
    measure: FilterMeasure;
    name: string;
    min: keyof MediaQuery;
    max: keyof MediaQuery;
}[] = [
    { measure: "durationSec", name: "Duration", min: "minDurationSec", max: "maxDurationSec" },
    { measure: "bitrateKbps", name: "Bitrate", min: "minBitrateKbps", max: "maxBitrateKbps" },
    { measure: "fps", name: "Fps", min: "minFps", max: "maxFps" },
    { measure: "resolution", name: "Resolution", min: "minResolution", max: "maxResolution" },
    { measure: "sizeMb", name: "Size", min: "minSizeMb", max: "maxSizeMb" },
];

/**
 * Everything filtered by measuring the file rather than by asking a person about it (§14e).
 *
 * Separated from `buildFilters` because it is a different kind of predicate, and the
 * difference matters for more than tidiness: none of these touch the per-user overlay, so
 * none of them can be viewer-relative and none needs `ratingAlias`. A measure is a fact about
 * the file and reads the same for everybody who can see it.
 */
const appendMeasureFilters = (
    query: MediaQuery,
    where: string[],
    params: Record<string, unknown>
): void => {
    for (const flat of FLAT_MEASURES) {
        const { column, scale } = MEASURE_SQL[flat.measure];

        where.push(
            ...rangeClauses(
                column,
                flat.name,
                query[flat.min] as number | undefined,
                query[flat.max] as number | undefined,
                scale,
                params
            )
        );
    }

    if (query.orientation) {
        where.push(ORIENTATION_SQL[query.orientation]);
    }

    if (query.fits) {
        where.push(FITS_SQL[query.fits]);
    }

    if (query.animated) {
        where.push(ANIMATED_SQL[query.animated]);
    }
};

/** The date filters, by the column each one reads (§14e "Dates"). */
const DATE_FILTERS: {
    column: string;
    from: "addedFrom" | "capturedFrom";
    to: "addedTo" | "capturedTo";
}[] = [
    { column: `m."addedAt"`, from: "addedFrom", to: "addedTo" },
    { column: `m."capturedAt"`, from: "capturedFrom", to: "capturedTo" },
];

/**
 * When the item was added or captured, between two calendar days, both inclusive.
 *
 * Compared as text, as `/clips` compares its own `addedFrom`: both columns are written in UTC
 * with the day first -- `addedAt` as `2026-10-31 18:00:00`, `capturedAt` as
 * `2026-10-31T18:00:00.000Z` -- so a bare day sorts before every moment of itself, and the
 * upper bound is "before the next day" rather than "at most this day", which would drop
 * everything after midnight on the last one. Plain comparisons on the column, so the partial
 * `idx_Media_list_addedAt` and `idx_Media_list_capturedAt` can serve them.
 *
 * An item with no captured date is NULL here and so matches no captured range, at either end.
 */
const appendDateFilters = (
    query: MediaQuery,
    where: string[],
    params: Record<string, unknown>
): void => {
    for (const { column, from, to } of DATE_FILTERS) {
        if (query[from]) {
            where.push(`${column} >= :${from}`);
            params[from] = query[from];
        }

        if (query[to]) {
            where.push(`${column} < date(:${to}, '+1 day')`);
            params[to] = query[to];
        }
    }
};

/**
 * The FROM clause, with the relevance join spliced in when it is needed.
 *
 * Relevance is the one sort whose ordering value does not exist on any table -- it is
 * computed by the FTS index for this particular query. So unlike every other sort, which
 * only changes the ORDER BY, this one changes what is being selected from.
 */
const fromClause = (query: MediaQuery, params: Record<string, unknown>): string =>
    withOverlay(
        query.sort === "relevance" && params.match !== undefined
            ? `${BASE_FROM} ${searchRepo.MATCH_JOIN_SQL}`
            : BASE_FROM,
        params
    );

/** The ORDER BY column, pointed at whichever overlay this query's ratings come from. */
const sortColumn = (query: MediaQuery, ratingAlias: string): string => {
    const column = SORT_COLUMNS[query.sort] || `m."addedAt"`;

    return query.sort === "rating" ? `${ratingAlias}."rating"` : column;
};

/**
 * Never-viewed items after the viewed ones, in both directions.
 *
 * SQLite puts NULLs first ascending, which for last viewed would open "longest ago" on every
 * item never opened at all -- most of the library -- ahead of the one watched a year back that
 * the order was asked for. Only here: on the other sorts NULLs are left where SQLite puts them
 * (see `SORT_COLUMNS`), because `NULLS LAST` on an indexed sort stops the index serving it.
 * This sort has no index to lose.
 */
const nullsLast = (query: MediaQuery): string => (query.sort === "lastViewed" ? " NULLS LAST" : "");

export interface ListResult {
    rows: MediaListRow[];
    page: number;
    pageSize: number;
    hasMore: boolean;
}

const SELECTION = `
    SELECT m."id", m."kind", m."title", m."durationMs", m."width", m."height",
           m."addedAt", m."capturedAt", m."probedAt",
           m."container", m."codec", m."videoProfile", m."pixFmt", m."audioCodec",
           m."listSize" AS "sizeBytes", m."listRelPath" AS "relPath",
           ${COVER_SELECTION},
           um."rating", um."favorite", ${WATCHED} AS "watched"
`;

/**
 * The three numbers `SORT_COLUMNS.random` needs, bound only when shuffling.
 *
 * Over a fixed range rather than one sized to the library (`rowidShuffleParams`), so a seed
 * keeps its order when a scan adds items -- leaving a shuffle and coming back shows the same
 * list.
 */
const shuffleBindings = (query: MediaQuery): Record<string, number> => {
    if (!isShuffle(query.sort)) {
        return {};
    }

    const { a, b, prime } = rowidShuffleParams(query.seed ?? 1);

    return { shuffleA: a, shuffleB: b, shufflePrime: prime };
};

/**
 * One page of the library.
 *
 * Offset paging, which is the right choice *now* and was the wrong one before. The cost of
 * an offset is walking the rows it skips; when the ORDER BY had no index that meant sorting
 * the whole library first, and the offset was the least of it. Against a partial index the
 * walk is index entries only: 0.1 ms at page 1, 4.8 ms at page 100, 184 ms at the last page
 * of 200k items -- cheap enough to buy direct addressing of any page.
 *
 * No count is taken here. See `countMedia`.
 */
/**
 * Sorts and filters that need the per-user row while *paging*, not merely while rendering.
 *
 * This is the distinction that decides whether a deep page is cheap. `um."rating"` as an
 * ordering, or "favourites only" as a filter, has to be known for every row the offset walks
 * past. Everything else only has to be known for the sixty rows that come back.
 */
/**
 * Items this viewer has hidden.
 *
 * Fetched as a list rather than joined, because `um."hidden" IS NULL` costs one indexed probe
 * per row the offset *walks past* -- 180,000 of them on the last page of a large library, and
 * it is what stopped the index being covering. Excluding a handful of ids instead keeps the
 * paging query inside the index entirely: measured at offset 180,000, 185 ms became 29 ms,
 * and at offset 60,000, 56 ms became 1.8 ms.
 *
 * Hiding is rare by nature, but not bounded by anything, so a viewer who has hidden a great
 * many items falls back to the join rather than building a vast parameter list.
 */
const HIDDEN_INLINE_LIMIT = 500;

const hiddenMediaIds = (userId: string): string[] | null => {
    // INDEXED BY because the planner will not pick the partial index on its own: with no
    // statistics it ties with `idx_UserMedia_rating` on `userId = ?` and takes that one, which
    // reads every overlay row the viewer has to find the few hidden ones -- 43 pages for 689
    // rows on the production replica, on every page of the grid and every home shelf, against
    // two. Naming it makes a renamed or dropped index an error rather than a quiet regression.
    const rows = db
        .prepare(
            `SELECT "mediaId" FROM "UserMedia" INDEXED BY "idx_UserMedia_hidden"
              WHERE "userId" = ? AND "hidden" IS NOT NULL
              LIMIT ?`
        )
        .all(userId, HIDDEN_INLINE_LIMIT + 1) as { mediaId: string }[];

    return rows.length > HIDDEN_INLINE_LIMIT ? null : rows.map((row) => row.mediaId);
};

/**
 * The paging statement for a query, in parts: what it reads, which rows count, in what order.
 *
 * `params` and `order` come back beside it because hydrating has to bind and order the same
 * way. Shared by `pageIds`, `orderedRowids` and `countMedia`, so a page of the grid, the whole
 * order the web process keeps for a shuffle (§20) and the count cannot disagree about what
 * matches or where it goes.
 *
 * `whole` says the statement reads the entire matching set -- a count, a kept order, a shuffled
 * page -- so it may start from an "any of" group's own items (`groupSourceSql`).
 */
const pagingStatement = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    overlayUserId: string | undefined,
    whole: boolean
): {
    from: string;
    where: string;
    pagingParams: Record<string, unknown>;
    params: Record<string, unknown>;
    order: string;
    /** Whose ratings the sort reads: the viewer's `um`, or a shared filter's owner's `oum`. */
    ratingAlias: string;
} => {
    const { where, params, ratingAlias, source, driven, fromFavorites } = buildFilters(
        query,
        userId,
        rootIds,
        overlayUserId,
        { drive: true, driveGroups: whole }
    );

    // Shuffle is an ordinary sort now, so it pages exactly like the others: filter, order,
    // offset. Its three numbers go into `params` because both the paging query and the
    // hydration below order by it.
    Object.assign(params, shuffleBindings(query));

    // Absent means "whichever way this sort naturally reads" -- ascending for a title,
    // descending for anything else. Defaulting to DESC here is what made picking "Title"
    // list the library from Z to A.
    const direction = (query.direction ?? naturalDirection(query.sort)) === "desc" ? "DESC" : "ASC";
    const order = `ORDER BY ${sortColumn(query, ratingAlias)} ${direction}${nullsLast(query)}, m."id" ${direction}`;

    /**
     * Page over the index, then join.
     *
     * SQLite applies OFFSET by counting *output* rows, so the four artifact joins and the
     * variant join are evaluated for every row that is then discarded -- at page 3000 that is
     * 180,000 rows joined five ways to produce sixty. The inner query below touches only the
     * partial index, so the rows it skips cost an index step each and nothing more.
     *
     * One extra row answers "is there another page" without counting. Comparing the page
     * length against the page size is wrong the moment a page can be legitimately short, and
     * a count is three orders of magnitude dearer than the page itself.
     *
     * Whether the join is needed is asked of the query less whatever it is driven from: a
     * group's ratings, or the favorites, are read by the source (`groupSourceSql`), not through
     * the join.
     */
    const rest: MediaQuery = {
        ...query,
        groups: driven === null ? query.groups : query.groups?.filter((g) => g !== driven),
        favorite: fromFavorites ? undefined : query.favorite,
    };
    const hidden = needsUserJoin(rest) ? null : hiddenMediaIds(userId);
    const pagingWhere = [...where];
    const pagingParams: Record<string, unknown> = { ...params };

    let pagingJoin = "";

    if (hidden === null) {
        // Either a per-user sort or filter is in play, or this viewer has hidden more items
        // than are worth inlining. Both mean the row has to be joined while paging.
        pagingJoin = `LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId`;

        // And when the predicates name somebody else's overlay, that has to be here too --
        // the WHERE clause below refers to it by alias.
        pagingJoin = withOverlay(pagingJoin, params);
    } else {
        // `um."hidden" IS NULL` was added by buildFilters and is now expressed by exclusion.
        const index = pagingWhere.indexOf(`um."hidden" IS NULL`);

        if (index >= 0) {
            pagingWhere.splice(index, 1);
        }

        if (hidden.length > 0) {
            pagingWhere.push(`m."id" NOT IN (${hidden.map((_, i) => `:hidden${i}`).join(", ")})`);
            hidden.forEach((id, i) => {
                pagingParams[`hidden${i}`] = id;
            });
        }
    }

    const relevanceJoin =
        query.sort === "relevance" && params.match !== undefined ? searchRepo.MATCH_JOIN_SQL : "";

    return {
        from: `${source} ${pagingJoin} ${relevanceJoin}`,
        where: pagingWhere.join(" AND "),
        pagingParams,
        params,
        order,
        ratingAlias,
    };
};

/**
 * The ids of one window of a query's ordering, from the paging query alone.
 *
 * Shared by `listMedia` and `shuffledIds`, so a home shelf drawing a sample and the grid
 * paging the same filter cannot disagree about what matches.
 */
const pageIds = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    overlayUserId: string | undefined,
    limit: number,
    offset: number
): { ids: string[]; params: Record<string, unknown>; order: string } => {
    // A shuffle reads its whole matching set whichever page is asked for; every other sort is a
    // walk that stops when the page is full.
    const { from, where, pagingParams, params, order } = pagingStatement(
        query,
        userId,
        rootIds,
        overlayUserId,
        isShuffle(query.sort)
    );

    const ids = db
        .prepare(`SELECT m."id" FROM ${from} WHERE ${where} ${order} LIMIT :limit OFFSET :offset`)
        .pluck()
        .all({ ...pagingParams, limit, offset }) as string[];

    return { ids, params, order };
};

export const listMedia = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    overlayUserId?: string
): ListResult => {
    const { ids, params, order } = pageIds(
        query,
        userId,
        rootIds,
        overlayUserId,
        query.limit + 1,
        query.page * query.limit
    );
    const hasMore = ids.length > query.limit;
    const wanted = ids.slice(0, query.limit);

    if (wanted.length === 0) {
        return { rows: [], page: query.page, pageSize: query.limit, hasMore: false };
    }

    /**
     * Hydrated through the *viewer's* overlay, whichever overlay did the filtering.
     *
     * A shared filter resolving against its owner asks about their ratings; it does not claim
     * their ratings are yours. The tile shows what you gave the item, or nothing.
     */
    const FROM = fromClause(query, params);

    const rows = db
        .prepare(
            `${SELECTION} ${FROM}
              WHERE m."id" IN (SELECT value FROM json_each(:ids))
              ${order}`
        )
        .all({ ...params, ids: JSON.stringify(wanted) }) as MediaListRow[];

    return { rows, page: query.page, pageSize: query.limit, hasMore };
};

/**
 * One page of the library as ids alone: `listMedia` without the hydration (§14b, §20).
 *
 * The same `pageIds` walk with the same extra row for `hasMore`, so the ids and their order are
 * exactly the page's -- for the viewer, which steps through the set and draws one item at a
 * time. The hydration it skips is the dear half: the four artifact joins, the overlay and the
 * tags for every row, about five cold pages a tile.
 */
export const listMediaIdsPage = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    overlayUserId?: string
): { ids: string[]; page: number; pageSize: number; hasMore: boolean } => {
    const { ids } = pageIds(
        query,
        userId,
        rootIds,
        overlayUserId,
        query.limit + 1,
        query.page * query.limit
    );

    return {
        ids: ids.slice(0, query.limit),
        page: query.page,
        pageSize: query.limit,
        hasMore: ids.length > query.limit,
    };
};

/**
 * One window of a query's ordering as ids **with their sort key**, for the library's All tab
 * (§14e "What a kind is").
 *
 * The same paging statement as `pageIds`, so the window is exactly the grid's rows in the grid's
 * order; the key is the ORDER BY's own expression, which is what lets the caller slot the
 * viewer's clips and stills between them by the same rule (`libraryMerge`). No hydration.
 */
export const pageKeys = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    overlayUserId: string | undefined,
    limit: number,
    offset: number
): { id: string; k: number | string | null }[] => {
    const { from, where, pagingParams, ratingAlias } = pagingStatement(
        query,
        userId,
        rootIds,
        overlayUserId,
        isShuffle(query.sort)
    );
    const direction = (query.direction ?? naturalDirection(query.sort)) === "desc" ? "DESC" : "ASC";
    const key = sortColumn(query, ratingAlias);

    return db
        .prepare(
            `SELECT m."id" AS "id", ${key} AS "k" FROM ${from} WHERE ${where}
              ORDER BY ${key} ${direction}${nullsLast(query)}, m."id" ${direction}
              LIMIT :limit OFFSET :offset`
        )
        .all({ ...pagingParams, limit, offset }) as { id: string; k: number | string | null }[];
};

/** An item's value in a query's order: what a bookmark keeps (§14c "A bookmark"). */
export type SortKey = number | string | null;

/**
 * One item's sort key under a query, or undefined when the query does not match it.
 *
 * The paging statement narrowed to the one id, so the key is the ORDER BY's own expression read
 * through the same joins -- a rating sort reads the overlay the grid reads.
 */
export const sortKeyOf = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    overlayUserId: string | undefined,
    mediaId: string
): { k: SortKey } | undefined => {
    const { from, where, pagingParams, ratingAlias } = pagingStatement(
        query,
        userId,
        rootIds,
        overlayUserId,
        false
    );

    return db
        .prepare(
            `SELECT ${sortColumn(query, ratingAlias)} AS "k" FROM ${from}
              WHERE ${where} AND m."id" = :bookmarkId`
        )
        .get({ ...pagingParams, bookmarkId: mediaId }) as { k: SortKey } | undefined;
};

/**
 * Where a bookmark sits in a query's order now: how many matching items come before it, and how
 * many of those arrived after `since` (§14c "A bookmark").
 *
 * By key rather than by finding the item, so the place holds when the bookmarked item itself has
 * left the list -- tagged out of an untagged view, say, which is the point of going through one.
 * "Before" is the ORDER BY read as a comparison: the key, then the id, in the sort's direction,
 * with NULLs where SQLite puts them (first ascending, last descending) or last both ways for the
 * sorts that ask (`nullsLast`). The key is bound with its own type, for `pageKeys`' reason (§4
 * "Keyset cursors must preserve the sort value's type").
 *
 * One range count over the matching set: at worst what `countMedia` costs, and paid when a
 * bookmarked list is opened rather than on every page.
 */
export const bookmarkPlace = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    overlayUserId: string | undefined,
    key: SortKey,
    mediaId: string,
    since: string
): { before: number; newSince: number } => {
    const { from, where, pagingParams, ratingAlias } = pagingStatement(
        query,
        userId,
        rootIds,
        overlayUserId,
        true
    );
    const ascending = (query.direction ?? naturalDirection(query.sort)) === "asc";
    const nullFirst = ascending && nullsLast(query) === "";
    const column = sortColumn(query, ratingAlias);
    const cmp = ascending ? "<" : ">";
    const tie = `m."id" ${cmp} :bookmarkId`;

    const before =
        key === null
            ? nullFirst
                ? `(${column} IS NULL AND ${tie})`
                : `(${column} IS NOT NULL OR (${column} IS NULL AND ${tie}))`
            : `(${nullFirst ? `${column} IS NULL OR ` : ""}${column} ${cmp} :bookmarkKey
                OR (${column} = :bookmarkKey AND ${tie}))`;

    const row = db
        .prepare(
            `SELECT count(*) AS "before",
                    coalesce(sum(m."addedAt" > :bookmarkSince), 0) AS "newSince"
               FROM ${from} WHERE ${where} AND ${before}`
        )
        .get({
            ...pagingParams,
            bookmarkId: mediaId,
            bookmarkSince: since,
            ...(key === null ? {} : { bookmarkKey: key }),
        }) as { before: number; newSince: number };

    return row;
};

/**
 * A uniform random sample of the items a query matches: the first `count` of a fresh shuffle.
 *
 * Ids only, for a caller that keeps the sample and draws from it rather than hydrating it all
 * -- the home page's shuffled shelves (§6, §20). Costs what a shuffled page does, a walk of the
 * whole matching set, which is exactly why the caller should not ask often.
 */
export const shuffledIds = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    count: number,
    seed: number,
    overlayUserId?: string
): string[] =>
    pageIds({ ...query, sort: "random", seed }, userId, rootIds, overlayUserId, count, 0).ids;

/**
 * A query's whole order, as rowids with each item's kind (§20 "A shuffle is sorted once").
 *
 * The paging statement without its window: one walk of the matching set, which is what any page
 * of a shuffle costs anyway, kept by the web process so the pages after it cost nothing like it.
 * Rowids rather than ids because the caller holds them in memory -- eight bytes each in a typed
 * array, against a 36-character string apiece -- and `stillMatching` turns them back into ids.
 *
 * The kind comes with each, as its index in `mediaKinds`, so one order taken without a kind
 * serves both kind tabs: a tab's order is the slots of its kind, in the same order (§20 "One walk
 * serves both kind tabs"). It is read from the same index entry as the rowid, so it costs nothing.
 *
 * Returns up to `cap + 1`, so a caller can tell an order it may keep from one too long to.
 */
export const orderedRowids = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    cap: number,
    overlayUserId?: string
): { rowids: number[]; kinds: Uint8Array } => {
    const { from, where, order, pagingParams } = pagingStatement(
        query,
        userId,
        rootIds,
        overlayUserId,
        true
    );
    const rows = db
        .prepare(`SELECT m."rowid", m."kind" FROM ${from} WHERE ${where} ${order} LIMIT :limit`)
        .raw()
        .all({ ...pagingParams, limit: cap + 1 }) as [number, MediaKind][];

    return {
        rowids: rows.map(([rowid]) => rowid),
        kinds: Uint8Array.from(rows, ([, kind]) => mediaKinds.indexOf(kind)),
    };
};

/** An item a kept order holds; its kind, because a look caps each kind separately (§5e). */
export interface MatchingRow {
    rowid: number;
    id: string;
    kind: MediaKind;
}

/**
 * Which of these rowids the query still matches, as ids, in the order given.
 *
 * The other half of a kept order: membership is decided again for the slice being served, with
 * exactly the query's own conditions -- listable, the viewer's libraries and hidden items, and the
 * filter itself -- so an item tagged, rated, hidden or trashed out of the set since the order was
 * taken does not come back with it. Driven from the rowids through a `CROSS JOIN`, which SQLite
 * never reorders: one rowid probe per item and the filter's own probes, never a walk.
 */
export const stillMatching = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    rowids: readonly number[],
    overlayUserId?: string
): MatchingRow[] => matchingIn("rowid", query, userId, rootIds, rowids, overlayUserId);

/**
 * Which of these ids the query matches, in the order given, with their rowids.
 *
 * `stillMatching` driven from ids: a look's order arrives as ids, ranked in the web process
 * from vectors filed under them (§5e "Search runs in two passes"), and becomes a kept order by
 * being checked against the rest of the query a slice at a time.
 */
export const matchingIds = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    ids: readonly string[],
    overlayUserId?: string
): MatchingRow[] => matchingIn("id", query, userId, rootIds, ids, overlayUserId);

const matchingIn = (
    key: "rowid" | "id",
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    wanted: readonly (number | string)[],
    overlayUserId?: string
): MatchingRow[] => {
    if (wanted.length === 0) {
        return [];
    }

    // Not driven from a mentions match: the list given is the starting point here, and the
    // match is one filter among the rest.
    const { where, params } = buildFilters(query, userId, rootIds, overlayUserId);

    return db
        .prepare(
            `SELECT m."rowid" AS "rowid", m."id" AS "id", m."kind" AS "kind"
               FROM json_each(:wanted) wanted
              CROSS JOIN "Media" m ON m."${key}" = wanted."value"
               LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
               ${params.overlayUserId === undefined ? "" : OVERLAY_JOIN}
              WHERE ${where.join(" AND ")}
              ORDER BY wanted."key"`
        )
        .all({ ...params, wanted: JSON.stringify(wanted) }) as MatchingRow[];
};

/**
 * The highest rowid in `Media`: a descent to one leaf, never a walk.
 *
 * It rises when an item is added, which is how a kept order notices that something has arrived
 * since it was taken, and it stands in for the library's size where a count would be a walk.
 * Without `AUTOINCREMENT` a purge of the newest item lets the next one reuse its rowid, so that
 * one arrival goes unnoticed -- until the kept order expires, which is minutes.
 */
export const newestRowid = (): number =>
    (db.prepare(`SELECT max(rowid) FROM "Media"`).pluck().get() as number | null) ?? 0;

/**
 * How many items match, exactly.
 *
 * Separate from the page on purpose (§20). This is a scan of the whole matching set -- 188 ms
 * at 200k items even with the index, against 0.4 ms for a page -- so folding it into every
 * page request would make paging cost far more than the rows it returns. What changes the
 * answer is the *filter*, and the filter is stable while a person pages through it, so the
 * caller fetches this once per filter and reuses it.
 *
 * The same number whatever the sort, shuffle included: a sort orders the matching set and
 * never changes it (§20).
 */
export const countMedia = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    overlayUserId?: string
): number => {
    /**
     * The paging statement's own FROM and WHERE, ordering left off.
     *
     * It used to join `UserMedia` for every row to test `hidden`, where paging excludes the
     * viewer's few hidden items by id and stays inside the index (§20 "Pages, not an endless
     * scroll"). Counting the same way reads what a page walk reads: on the production replica
     * 722 pages → 538 for untagged videos, 460 → 275 for all videos.
     */
    const { from, where, pagingParams } = pagingStatement(
        query,
        userId,
        rootIds,
        overlayUserId,
        true
    );

    return db
        .prepare(`SELECT count(*) AS n FROM ${from} WHERE ${where}`)
        .pluck()
        .get(pagingParams) as number;
};

export interface MediaDetailRow extends MediaListRow {
    /**
     * Whether this viewer has hidden the item.
     *
     * Present on the detail but not the list, because the list has already excluded hidden
     * items -- there, the column would be a constant. Here it is what lets the UI show the
     * control in the right state rather than guessing.
     */
    hidden: number | null;
    /** Whether this viewer has watched it, by `WATCHED` (§14b): 1 or 0, never null. */
    watched: 0 | 1;
    /**
     * This viewer's private note, or null (§6, §14b).
     *
     * On the detail only. A grid tile has nowhere to put two thousand characters, and
     * joining every tile to text it would never draw is payload spent on nothing.
     */
    note: string | null;
    spriteVttPath: string | null;
    spriteVttGeneratedAt: string | null;
    bitrate: number | null;
    fps: number | null;
    isVfr: 1 | null;
    audioChannels: number | null;
    /** The original file's mtime in epoch milliseconds, as the scanner recorded it. */
    fileMtime: number;
    rootId: string;
    rootLabel: string;
    rootWritable: number | null;
    relPath: string;
}

/** What exporting a reel to an editor needs about each item it draws on (§14d). */
export interface EditorExportFactsRow {
    id: string;
    relPath: string;
    rootId: string;
    durationMs: number | null;
    width: number | null;
    height: number | null;
    container: string | null;
    audioCodec: string | null;
    audioChannels: number | null;
    fps: number | null;
    fpsNum: number | null;
    fpsDen: number | null;
    isVfr: 1 | null;
    timecodeStart: string | null;
}

/**
 * Editor-export facts for items the caller has **already** decided the viewer can reach.
 *
 * No viewer filter, like `clipRepo.listByIds`: the ids come out of `listReelEntries`, which
 * applied the reel's read rule and the viewer's libraries, and stating that rule twice is how
 * the two come to disagree. The original file only, through `ORIGINAL_FILE_JOIN` -- a
 * timeline references the file somebody filmed, never a rendition the app made.
 */
export const listEditorExportFacts = (mediaIds: string[]): EditorExportFactsRow[] =>
    mediaIds.length === 0
        ? []
        : (db
              .prepare(
                  `SELECT m."id", f."relPath", f."rootId", m."durationMs", m."width", m."height",
                          m."container", m."audioCodec", m."audioChannels", m."fps",
                          m."fpsNum", m."fpsDen", m."isVfr", m."timecodeStart"
                     FROM "Media" m
                     ${ORIGINAL_FILE_JOIN}
                    WHERE m."id" IN (SELECT value FROM json_each(?))`
              )
              .all(JSON.stringify(mediaIds)) as EditorExportFactsRow[]);

export const findDetail = (
    mediaId: string,
    userId: string,
    rootIds: string[]
): MediaDetailRow | undefined => {
    if (rootIds.length === 0) {
        return undefined;
    }

    const rootParams = Object.fromEntries(rootIds.map((id, i) => [`root${i}`, id]));

    return db
        .prepare(
            `SELECT m."id", m."kind", m."title", m."durationMs", m."width", m."height",
                    m."addedAt", m."capturedAt", m."probedAt", m."codec", m."container",
                    m."bitrate", m."fps", m."videoProfile", m."pixFmt", m."audioCodec",
                    m."audioChannels", m."isVfr",
                    f."size" AS "sizeBytes", f."mtime" AS "fileMtime", f."relPath", f."rootId",
                    r."label" AS "rootLabel", r."writable" AS "rootWritable",
                    ${COVER_SELECTION},
                    spriteVtt."relPath" AS "spriteVttPath",
                    spriteVtt."generatedAt" AS "spriteVttGeneratedAt",
                    um."rating", um."favorite", um."hidden", ${WATCHED} AS "watched", um."note"
             ${BASE_FROM}
             ${ORIGINAL_FILE_JOIN}
             JOIN "MediaRoot" r ON r."id" = f."rootId"
             LEFT JOIN "Artifact" spriteVtt ON spriteVtt."mediaId" = m."id"
                                           AND spriteVtt."kind" = 'spriteVtt'
                                           AND spriteVtt."ordinal" = 0
              WHERE m."id" = :mediaId
                AND f."state" = 'active'
                AND f."rootId" IN (${rootIds.map((_, i) => `:root${i}`).join(", ")})`
        )
        .get({ mediaId, userId, ...rootParams }) as MediaDetailRow | undefined;
};

/** Which artifact the art route wants: the item's effective cover, or one named row. */
export type ArtifactTarget =
    { effectiveCover: true } | { effectiveCover: false; kind: ArtifactKind; ordinal: number };

/**
 * An item's artifact, if someone who can see these roots may see the item — in one statement.
 *
 * The art route asks this once per grid tile, sixty to a page, on the thread that serves every
 * other request. It used to be two statements, a visibility check and then the artifact row,
 * and before that `findDetail`'s nine probes: each one a chance at a page-cache miss on a disk
 * ffmpeg is also reading, and on one thread every tile waits for the slowest (§20). The
 * visibility conditions must stay those of `findDetail`, or a tile would draw for an item its
 * detail page reports as missing.
 *
 * "Not visible" and "no such artifact" both come back undefined, deliberately: a viewer must
 * not be able to tell an item they cannot open from one that does not exist.
 *
 * `includeTrashed` also sees an item in the bin, for the trash page (§10), which is
 * admin-only. Artifacts are kept until purge precisely so the bin can be looked at rather
 * than guessed at, and without this every cover on that page was a broken image. Nobody else
 * gets it: to them a trashed item has left the library, and a cover would say otherwise.
 */
export const findVisibleArtifact = (
    mediaId: string,
    rootIds: string[],
    target: ArtifactTarget,
    options: { includeTrashed?: boolean } = {}
): ArtifactRow | undefined => {
    if (rootIds.length === 0) {
        return undefined;
    }

    return (
        findListedArtifact(mediaId, rootIds, target) ??
        findArtifactThroughFile(mediaId, rootIds, target, options)
    );
};

const ARTIFACT_COLUMNS = `a."id", a."mediaId", a."kind", a."ordinal", a."relPath", a."width",
    a."height", a."tileCount", a."intervalMs", a."bytes", a."atMs", a."source",
    a."createdByUserId", a."label", a."generatorVersion", a."generatedAt"`;

/**
 * The fast path, for an item the library lists: visibility from `Media`'s own denormalised
 * `listable` and `listRootId` rather than through `MediaFileLink` and `MediaFile`.
 *
 * Measured on the production database from an empty cache, 60 covers: 28 pages each through the
 * file, 13 this way (2026-11-28) -- and the web process froze for 4.7 s on a cold home page
 * doing those lookups one after another on its one thread (§20).
 *
 * Exactly as strict, never looser: `listable` is the original file being active (and a media
 * file), and `listRootId` is that file's root, so a row found here is one the statement through
 * the file finds too. A miss is not an answer -- an item that is not listed (an admin's trashed
 * one, an original classified as a companion) falls through to the statement that was always
 * asked, so nothing that drew before stops drawing.
 *
 * The effective cover is two branches rather than `COALESCE` into a second probe of Artifact by
 * id: the generated cover's row is already in hand from the (mediaId, kind, ordinal) index.
 */
const findListedArtifact = (
    mediaId: string,
    rootIds: string[],
    target: ArtifactTarget
): ArtifactRow | undefined => {
    const roots = rootIds.map((_, i) => `:root${i}`).join(", ");
    const listed = `m."id" = :mediaId AND m."listable" = 1 AND m."listRootId" IN (${roots})`;
    const params = {
        mediaId,
        ...Object.fromEntries(rootIds.map((id, i) => [`root${i}`, id])),
    };

    if (target.effectiveCover) {
        return db
            .prepare(
                `SELECT ${ARTIFACT_COLUMNS}
                   FROM "Media" m
                   JOIN "Artifact" a ON a."id" = m."coverArtifactId"
                  WHERE ${listed}
                 UNION ALL
                 SELECT ${ARTIFACT_COLUMNS}
                   FROM "Media" m
                   JOIN "Artifact" a ON a."mediaId" = m."id"
                                    AND a."kind" = 'cover'
                                    AND a."ordinal" = 0
                  WHERE ${listed} AND m."coverArtifactId" IS NULL`
            )
            .get(params) as ArtifactRow | undefined;
    }

    return db
        .prepare(
            `SELECT ${ARTIFACT_COLUMNS}
               FROM "Media" m
               JOIN "Artifact" a ON a."mediaId" = m."id"
                                AND a."kind" = :kind
                                AND a."ordinal" = :ordinal
              WHERE ${listed}`
        )
        .get({ ...params, kind: target.kind, ordinal: target.ordinal }) as ArtifactRow | undefined;
};

/** The statement through the original file: the trashed bin's covers, and anything unlisted. */
const findArtifactThroughFile = (
    mediaId: string,
    rootIds: string[],
    target: ArtifactTarget,
    options: { includeTrashed?: boolean }
): ArtifactRow | undefined => {
    const rootParams = Object.fromEntries(rootIds.map((id, i) => [`root${i}`, id]));

    // The effective cover is the chosen one when there is a choice, else the generated
    // ordinal-0 cover — the same rule as `artifactRepo.findEffectiveCover`.
    const artifactJoin = target.effectiveCover
        ? `LEFT JOIN "Artifact" generated ON generated."mediaId" = m."id"
                                          AND generated."kind" = 'cover'
                                          AND generated."ordinal" = 0
           JOIN "Artifact" a ON a."id" = COALESCE(m."coverArtifactId", generated."id")`
        : `JOIN "Artifact" a ON a."mediaId" = m."id"
                            AND a."kind" = :kind
                            AND a."ordinal" = :ordinal`;

    return db
        .prepare(
            `SELECT a."id", a."mediaId", a."kind", a."ordinal", a."relPath", a."width",
                    a."height", a."tileCount", a."intervalMs", a."bytes", a."atMs", a."source",
                    a."createdByUserId", a."label", a."generatorVersion", a."generatedAt"
               FROM "Media" m
               ${ORIGINAL_FILE_JOIN}
               ${artifactJoin}
              WHERE m."id" = :mediaId
                AND (f."state" = 'active' OR (:trashed = 1 AND f."state" = 'trashed'))
                AND f."rootId" IN (${rootIds.map((_, i) => `:root${i}`).join(", ")})`
        )
        .get({
            mediaId,
            trashed: options.includeTrashed ? 1 : 0,
            ...rootParams,
            ...(target.effectiveCover ? {} : { kind: target.kind, ordinal: target.ordinal }),
        }) as ArtifactRow | undefined;
};

/**
 * How much of the library this viewer can actually open, for the navigation counts (§14).
 *
 * It counts the same population `countMedia` does — `listable`, not hidden, in an accessible
 * root — because the number sits beside a grid the viewer is about to scroll. Counting `Media`
 * instead reported items whose only file is archived or trashed: a library that promised ten
 * and delivered five, with nothing on screen to explain the other five and no way to reach
 * them. The breakdown by kind is one grouped pass rather than three filtered counts, because
 * an exact count is a scan of the matching set (§20) and the nav asks for all three at once.
 *
 * Not expressed through `buildFilters`: that builds a *query*, and everything it adds beyond
 * these three predicates — search, tags, ratings, the overlay — is something the nav never
 * asks about, so routing through it would cost a `MediaQuery` this caller has to invent.
 */
export const countVisible = (
    userId: string,
    rootIds: string[]
): { total: number; videos: number; images: number } => {
    if (rootIds.length === 0) {
        // No accessible roots must count nothing, not everything.
        return { total: 0, videos: 0, images: 0 };
    }

    const rootParams = Object.fromEntries(rootIds.map((id, i) => [`root${i}`, id]));

    return db
        .prepare(
            // COALESCE because sum() over no rows is NULL, not 0 -- an empty library would
            // otherwise report null counts where the UI expects a number.
            `SELECT count(*) AS "total",
                    COALESCE(sum(CASE WHEN m."kind" = 'video' THEN 1 ELSE 0 END), 0) AS "videos",
                    COALESCE(sum(CASE WHEN m."kind" = 'image' THEN 1 ELSE 0 END), 0) AS "images"
             ${COUNT_FROM}
              WHERE m."listable" = 1
                AND um."hidden" IS NULL
                AND m."listRootId" IN (${rootIds.map((_, i) => `:root${i}`).join(", ")})`
        )
        .get({ userId, ...rootParams }) as { total: number; videos: number; images: number };
};

/**
 * The population every stage is measured against (§13c).
 *
 * The *denominator* for the numerator `mediaIdsNeedingStage` produces, so it must select the
 * same items. Counting a wider set — items whose file was trashed, or whose classification says
 * it is a sidecar rather than media — gives a bar that can never reach its own end, because the
 * sweep will never select the difference. Both start from `listable = 1`, the trigger-maintained
 * form of "the original file is active and media"; a test asserts the two agree.
 *
 * It used to spell that condition out as a join of every item to its link and file: ~3,450
 * pages on the real library, 4 s on the NAS. `idx_Media_listable_probed_kind` holds exactly the
 * two columns this splits by, so the count reads ~50 pages of index and no row. Grouped rather
 * than summed with `CASE`: a `CASE` that tests `probedAt` does not match the indexed expression,
 * and the plan goes back to reading every row.
 *
 * The probed counts are the population of a stage that waits on the probe (`needsProbe`): the
 * sweep never selects an item the probe has not read, so measuring those stages against every
 * item would leave each bar short of its end by exactly the files that cannot be read.
 */
export const countProcessable = (): {
    image: number;
    video: number;
    probedImage: number;
    probedVideo: number;
} => {
    const rows = db
        .prepare(
            `SELECT "kind", "probedAt" IS NOT NULL AS "probed", count(*) AS "count"
               FROM "Media" INDEXED BY "idx_Media_listable_probed_kind"
              WHERE "listable" = 1
              GROUP BY "probedAt" IS NOT NULL, "kind"`
        )
        .all() as { kind: string; probed: 0 | 1; count: number }[];
    const counts = { image: 0, video: 0, probedImage: 0, probedVideo: 0 };

    for (const row of rows) {
        const kind = row.kind === "image" ? "image" : "video";

        counts[kind] += row.count;

        if (row.probed === 1) {
            counts[kind === "image" ? "probedImage" : "probedVideo"] += row.count;
        }
    }

    return counts;
};

export interface FacetCountRow {
    tagId: string;
    kind: string;
    name: string;
    colorKey: string | null;
    /** Somebody's own tag rather than the library's (§6), 1 or null like every flag. */
    private: 1 | null;
    count: number;
}

/**
 * Counts for a named set of tags under the current filter (§5c, §20).
 *
 * **The only facet counter, and it counts exactly.** It used to be the exception -- the
 * uncapped path that kept a selected chip from vanishing -- beside a `facetCounts` that
 * discovered values by scanning the filtered library and therefore had to stop at a sample.
 * That pairing is gone: the values come from the vocabulary now
 * (`tagRepo.listFacetValues`), and this counts the ones about to be drawn.
 *
 * What makes an exact count affordable is the direction of the query. It asks, per tag,
 * "how many of *your* assignments survive the filter" -- driven from `idx_MediaTag_tagId`,
 * which covers the scope and the item so no `MediaTag` row is read, then one primary-key
 * probe per assignment. The cost is the tagging, not the library, so it does
 * not grow with the 200k items the cap was there to protect against. Asked the other way
 * round -- build the filtered set, then group the tags in it -- the library is the cost and
 * a cap is the only answer.
 *
 * Hence `EXISTS` rather than `mediaId IN (SELECT ...)`. The `IN` form materialises the whole
 * filtered set once per request before any tag is counted, which is the scan being avoided;
 * correlating on `m."id"` lets the planner start from the assignments instead.
 *
 * The count can legitimately be zero: with AND semantics a filter can exclude everything a
 * tag is on, and showing "Noir (0)" is how someone understands why the grid is empty and
 * what to click to fix it.
 */
export const facetCountsForTags = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    tagIds: string[],
    /** Whose ratings the query asks about, exactly as for `listMedia` (§6). */
    overlayUserId?: string
): FacetCountRow[] => {
    if (tagIds.length === 0) {
        return [];
    }

    const { where, params } = buildFilters(query, userId, rootIds, overlayUserId);
    const FROM = fromClause(query, params);
    const placeholders = tagIds.map((_, i) => `:wanted${i}`).join(", ");

    tagIds.forEach((tagId, i) => {
        params[`wanted${i}`] = tagId;
    });

    return db
        .prepare(
            // The two systems pair exactly -- a tag with an owner is only ever assigned to that
            // owner (§6) -- so a visible tag's visible assignments are one system's, and a
            // library tag's count is the same for everybody.
            `SELECT t."id" AS "tagId", t."kind", t."name", t."colorKey",
                    CASE WHEN t."ownerId" IS NOT NULL THEN 1 END AS "private",
                    (
                        SELECT count(*) FROM "MediaTag" mt
                         WHERE mt."tagId" = t."id"
                           AND (mt."userId" IS NULL OR mt."userId" = :userId)
                           AND EXISTS (
                               SELECT 1 ${FROM}
                                WHERE ${where.join(" AND ")} AND m."id" = mt."mediaId"
                           )
                    ) AS "count"
               FROM "Tag" t
              -- On the *tag*, not only on its assignments: somebody else's private tag is not
              -- there at all, rather than there with a count of nought (§6).
              WHERE t."id" IN (${placeholders})
                AND (t."ownerId" IS NULL OR t."ownerId" = :userId)`
        )
        .all(params) as FacetCountRow[];
};

/**
 * The filter panel's Favourites chip for one facet: how many favourite tags of it somebody has
 * (§14e "Favourites ♥"). Null when they have none, which is the panel's cue to leave the chip
 * out. One room's favourites (§21).
 */
export const favoriteTagCount = (
    domain: DomainKind,
    userId: string,
    kind: string
): { tags: number } | null => {
    const { tags } = db
        .prepare(
            `SELECT count(*) AS "tags" FROM "UserTag" ut
               JOIN "Tag" t ON t."id" = ut."tagId" AND t."kind" = ? AND t."domain" = ?
                    AND (t."ownerId" IS NULL OR t."ownerId" = ?)
              WHERE ut."userId" = ? AND ut."favorite" IS NOT NULL`
        )
        .get(kind, domain, userId, userId) as { tags: number };

    return tags === 0 ? null : { tags };
};

/**
 * The files of these items, with their library's label, for a face card to name (§5f): one
 * primary-key probe an id, driven from the ids as `listByIds` is. Visibility is the caller's — the
 * ids come from a read that already kept to the viewer's libraries.
 */
export const filesOf = (
    ids: readonly string[]
): { id: string; relPath: string | null; rootLabel: string | null }[] =>
    ids.length === 0
        ? []
        : (db
              .prepare(
                  `SELECT m."id", m."listRelPath" AS "relPath", r."label" AS "rootLabel"
                     FROM json_each(?) wanted
                    CROSS JOIN "Media" m ON m."id" = wanted."value"
                     LEFT JOIN "MediaRoot" r ON r."id" = m."listRootId"`
              )
              .all(JSON.stringify([...new Set(ids)])) as {
              id: string;
              relPath: string | null;
              rootLabel: string | null;
          }[]);

/**
 * Hydrates a known set of items, in the order asked for.
 *
 * For lists whose membership is decided elsewhere — a playlist, a shelf — where the order is
 * the caller's and not a sort over the library. Everything else the grid guarantees still
 * holds: `listable`, the viewer's accessible roots, and their hidden items are all applied
 * here rather than trusted to the caller.
 *
 * An id that fails any of those simply does not come back. That is deliberate and is not a
 * deletion: a playlist keeps its entry for an item on an unmounted library, and the entry
 * reappears when the library does (§12b).
 */
export const listByIds = (ids: string[], userId: string, rootIds: string[]): MediaListRow[] => {
    if (ids.length === 0 || rootIds.length === 0) {
        return [];
    }

    const params: Record<string, unknown> = { userId, ids: JSON.stringify(ids) };
    const rootPlaceholders = rootIds.map((_, i) => `:root${i}`).join(", ");

    rootIds.forEach((id, i) => {
        params[`root${i}`] = id;
    });

    // Driven from the ids, and the CROSS JOIN is what keeps it so. Written as a filter on
    // `Media`, the planner took the root clause as its way in and walked every listable item in
    // an `idx_Media_list_*` index to find the dozen asked for -- 315 pages on the production
    // replica, growing with the library, for a playlist shelf or a lookup of the tiles on
    // screen (§20). SQLite never reorders a CROSS JOIN, so this is one primary-key probe per id.
    const rows = db
        .prepare(
            `${SELECTION}
               FROM json_each(:ids) wanted
              CROSS JOIN "Media" m ON m."id" = wanted."value"
               LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
              ${TILE_JOINS}
              WHERE m."listable" = 1
                AND um."hidden" IS NULL
                AND m."listRootId" IN (${rootPlaceholders})`
        )
        .all(params) as MediaListRow[];

    const byId = new Map(rows.map((row) => [row.id, row]));

    return ids.map((id) => byId.get(id)).filter((row): row is MediaListRow => row !== undefined);
};

/**
 * Items this viewer has viewed, most recent first (§6).
 *
 * Its own query rather than the grid's `lastViewed` sort, because it is a walk of one user's
 * small overlay table: the partial index on `UserMedia(userId, lastViewedAt) WHERE lastViewedAt
 * IS NOT NULL` makes it a handful of index steps regardless of how large the library is.
 *
 * **Driven from `UserMedia`, and the `CROSS JOIN` is what says so.** It used to be the grid's
 * `FROM "Media" m LEFT JOIN "UserMedia" um`, and with no statistics the planner kept `Media` as
 * the outer loop: it walked every listable item through a `listRootId` index, read each one's
 * full row, probed the overlay and the four tile joins for all of them, and sorted the
 * survivors — 2,036 pages for twelve rows on the production replica, and the 32-second
 * statement behind a 43-second `/api/home` after a restart (§20). SQLite never reorders a
 * `CROSS JOIN`, so the walk is `idx_UserMedia_viewed` newest first, a primary-key probe per
 * candidate, and it stops at the limit with no sort.
 */
export const listRecentlyViewed = (
    userId: string,
    rootIds: string[],
    limit: number
): MediaListRow[] => {
    if (rootIds.length === 0) {
        return [];
    }

    const params: Record<string, unknown> = { userId, limit };
    const rootPlaceholders = rootIds.map((_, i) => `:root${i}`).join(", ");

    rootIds.forEach((id, i) => {
        params[`root${i}`] = id;
    });

    return db
        .prepare(
            `${SELECTION}
               FROM "UserMedia" um
              CROSS JOIN "Media" m ON m."id" = um."mediaId"
              ${TILE_JOINS}
              WHERE um."userId" = :userId
                AND um."lastViewedAt" IS NOT NULL
                AND um."hidden" IS NULL
                AND m."listable" = 1
                AND m."listRootId" IN (${rootPlaceholders})
              ORDER BY um."lastViewedAt" DESC
              LIMIT :limit`
        )
        .all(params) as MediaListRow[];
};

/**
 * Just the ids matching a query, up to a cap.
 *
 * For acting on a filtered set rather than displaying it (§5d). Ids only, because the caller
 * is about to write to each one and has no use for cover URLs or ratings — and because a
 * bulk operation's working set has to fit in memory where a page of the grid does not.
 *
 * The cap is the caller's, and hitting it is the caller's problem to report: silently acting
 * on the first ten thousand of a larger set is the failure mode this exists to prevent.
 */
export const listMediaIds = (
    query: MediaQuery,
    userId: string,
    rootIds: string[],
    cap: number,
    overlayUserId?: string
): string[] => {
    const { where, params, source } = buildFilters(query, userId, rootIds, overlayUserId, {
        drive: true,
    });

    return (
        db
            .prepare(
                `SELECT m."id" ${withOverlay(
                    // Relevance resolves its match through the FTS join; every other sort
                    // filters through the subquery and needs nothing beyond the minimal FROM.
                    query.sort === "relevance" && params.match !== undefined
                        ? `${countFrom(source)} ${searchRepo.MATCH_JOIN_SQL}`
                        : countFrom(source),
                    params
                )}
                  WHERE ${where.join(" AND ")}
                  LIMIT :cap`
            )
            .all({ ...params, cap }) as { id: string }[]
    ).map((row) => row.id);
};
