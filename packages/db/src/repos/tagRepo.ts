import { randomUUID } from "node:crypto";

import {
    allowsPrivate,
    ConflictError,
    isTypoOf,
    nameCore,
    mysteryLabel,
    SETTING_KEYS,
    type MarkFilter,
    mediaKinds,
    normalizeName,
    squashName,
    tagNamePatterns,
    ValidationError,
    canHonor,
    type DomainKind,
    SHARP_PICTURE_PX,
    SOFT_PICTURE_PX,
    TAG_PANELS_OVER_ITEMS,
    TAG_RATING_MINIMUM,
    tagBrowseNaturalDirection,
    KEYWORD_SEVERAL,
    type ShuffleParams,
    type SortDirection,
    type TagKeywordAmount,
    type TagKeywordsOn,
    type TagBrowsePicture,
    type TagBrowseRating,
    type TagBrowseSharpness,
    type TagBrowseSize,
    type TagScope,
    type TagBrowseSort,
    type TagBrowseYesNo,
} from "@private-stock/core";

import { db } from "../db.js";
import { tagNameMatchSql } from "../tagNameMatch.js";
import { notHiddenSql } from "./hiddenSql.js";
import * as settingRepo from "./settingRepo.js";
import { type TagFoundBy, foundInTextSql } from "./itemFacts.js";
import { carryKeywords, dropForKind } from "./tagKeywordRepo.js";
import { carryLinks } from "./tagLinkRepo.js";
import { WATCHED } from "./userMediaRepo.js";

/**
 * Faceted tags and their assignments (§5b).
 *
 * One table for genres, performers, series and studios, distinguished by `kind`. The thing
 * this repo is careful about is `source`: an assignment made by filename parsing or by AI
 * must be replaceable without touching what a person typed, because otherwise nobody ever
 * dares re-run those stages and the library ossifies.
 */

export interface TagRow {
    id: string;
    kind: string;
    name: string;
    nameNorm: string;
    colorKey: string | null;
    description: string | null;
    /** NULL for the library's vocabulary; a user id for that person's own (§6). */
    ownerId: string | null;
    /** Who coined the name, or null once that account is gone (§6). */
    createdById: string | null;
    /**
     * The room whose vocabulary it is in (§21). Written only by `ensureTag`, from a
     * `DomainKind`, and never changed.
     */
    domain: DomainKind;
    /** 1 for a performer nobody can name yet: `name` is only a label (§6 "Mystery performers"). */
    unnamed: 1 | null;
}

export interface TagWithCountRow extends TagRow {
    mediaCount: number;
    /** Display name of whoever coined it, or null once that account is gone. */
    createdBy: string | null;
    /** Its other names, alphabetically (§5b "Aliases"). */
    aliases: string[];
}

/**
 * The aliases of the tag in scope as `t`, as a JSON array, for a listing to carry.
 *
 * A correlated subquery rather than another join, because the listings already group by tag to
 * count assignments and a second one-to-many join would multiply every count by the number of
 * aliases.
 */
const ALIASES_COLUMN = `(SELECT json_group_array(a."name" ORDER BY a."name" COLLATE NOCASE)
                           FROM "TagAlias" a WHERE a."tagId" = t."id") AS "aliases"`;

/** `ALIASES_COLUMN` as SQLite returns it, before parsing. */
type WithAliasesJson<T> = Omit<T, "aliases"> & { aliases: string };

const parseAliases = <T>(row: WithAliasesJson<T>): Omit<T, "aliases"> & { aliases: string[] } => ({
    ...row,
    aliases: JSON.parse(row.aliases) as string[],
});

/**
 * A search on a tag's name *or any of its aliases*, for the tag in scope as `t`.
 *
 * Every box that finds a tag by typing goes through this -- the vocabulary screen, the merge
 * picker, the facet modal -- so somebody who knows a performer by a married name finds them
 * under either. Bound to `tagNamePatterns` as `:search` and `:searchSquashed`.
 */
const NAME_OR_ALIAS_MATCH = `(${tagNameMatchSql("t", "search", "searchSquashed")}
        OR EXISTS (SELECT 1 FROM "TagAlias" a
                    WHERE a."tagId" = t."id"
                      AND ${tagNameMatchSql("a", "search", "searchSquashed")}))`;

/**
 * The search condition for a box that finds tags by typing, with a typo fallback (§5b).
 *
 * The patterns first: a prefix of any word, or the glued spelling anywhere. Only when nothing in
 * scope matches them does it fall back to `isTypoOf` — "margret" finding "Aunt Margaret" — and
 * then the condition is the list of tags that are one or two slips away. Never both at once: a
 * close spelling ranked beside an exact match is how fuzzy search buries what was typed.
 *
 * The decision is made on `scope` alone, before the caller's other conditions, so that two
 * queries built from the same scope — a facet's list and its total — always take the same branch
 * and cannot disagree. The cost is that a match that the caller then filters out (an unused tag,
 * on a page that shows only used ones) still suppresses the fallback.
 *
 * The fallback reads the whole scoped vocabulary into JS, which is thousands of short names and
 * happens only on a search that found nothing.
 */
const tagSearchCondition = (
    search: string,
    scope: { domain: DomainKind; owner: TagVocabulary; kind?: string }
): { sql: string; params: Record<string, unknown> } | null => {
    const patterns = tagNamePatterns(search);

    if (!patterns) {
        return null;
    }

    const scopeSql = `t."domain" = :domain AND ${inVocabulary('t."ownerId"', scope.owner)}${scope.kind ? ` AND t."kind" = :kind` : ""}`;
    const scopeParams: Record<string, unknown> = {
        domain: scope.domain,
        owner: vocabularyOwner(scope.owner),
    };

    if (scope.kind) {
        scopeParams.kind = scope.kind;
    }

    const literal = { search: patterns.words, searchSquashed: patterns.squashed };

    const matched = db
        .prepare(`SELECT 1 FROM "Tag" t WHERE ${scopeSql} AND ${NAME_OR_ALIAS_MATCH} LIMIT 1`)
        .get({ ...scopeParams, ...literal });

    if (matched) {
        return { sql: NAME_OR_ALIAS_MATCH, params: literal };
    }

    const names = db
        .prepare(
            `SELECT t."id", t."nameNorm" FROM "Tag" t WHERE ${scopeSql}
             UNION ALL
             SELECT t."id", a."nameNorm" FROM "TagAlias" a JOIN "Tag" t ON t."id" = a."tagId"
              WHERE ${scopeSql}`
        )
        .all(scopeParams) as { id: string; nameNorm: string }[];

    const ids = [
        ...new Set(names.filter((row) => isTypoOf(search, row.nameNorm)).map((row) => row.id)),
    ];

    return {
        sql: `t."id" IN (SELECT value FROM json_each(:typoIds))`,
        params: { typoIds: JSON.stringify(ids) },
    };
};

export interface MediaTagRow {
    tagId: string;
    kind: string;
    name: string;
    colorKey: string | null;
    source: "user" | "filename" | "scraper" | "ai" | "ocr";
    confidence: number | null;
    position: number | null;
    /** Display name of whoever applied it, or null once that account is gone (§6). */
    addedBy: string | null;
    /** 1 when this is one of the viewer's own tags; null when it is the library's. */
    private: 1 | null;
    /** 1 when its name is only a label (§6 "Mystery performers"). */
    unnamed: 1 | null;
}

const SELECT_COLUMNS = `"id", "kind", "name", "nameNorm", "colorKey", "description", "ownerId", "createdById", "domain", "unnamed"`;

/**
 * The vocabulary this viewer can see: the library's, plus their own.
 *
 * Written once and reused, because getting it wrong in one query is how somebody else's
 * private tag ends up in a list. `userId` is null only for callers that genuinely want the
 * library's alone -- the search index is the one that does (§5c).
 */
const VISIBLE_TO = `("ownerId" IS NULL OR "ownerId" = ?)`;

export const findById = (tagId: string): TagRow | undefined =>
    db.prepare(`SELECT ${SELECT_COLUMNS} FROM "Tag" WHERE "id" = ?`).get(tagId) as
        TagRow | undefined;

export interface ResolvedName {
    tag: TagRow;
    /** Whether the name matched the tag's own name or one of its aliases. */
    via: "name" | "alias";
}

/**
 * The tag a typed name means within one vocabulary, by its name or by an alias (§5b).
 *
 * It replaced `findByName`, which asked only "is this some tag's name". Every caller of that was
 * really asking "which tag does somebody mean", and the two answers differ exactly when an alias
 * is involved.
 *
 * `ownerId` names *which* vocabulary to look in, and null means the library's. It is not a
 * filter that widens: asking for the library's "beach" must not answer with somebody's private
 * one, or creating a library tag would silently adopt a private row. `domain` narrows it the
 * same way (§21): the Parlour's "Jane" is not the Cellar's.
 *
 * Unambiguous by construction: within a vocabulary a normalised name belongs to at most one tag,
 * as its name or as an alias (`setAliases` and the services enforce it), so there is never a
 * choice between a name and an alias to make here.
 */
export const resolveName = (
    domain: DomainKind,
    kind: string,
    name: string,
    ownerId: string | null
): ResolvedName | undefined => {
    const nameNorm = normalizeName(name);

    if (!nameNorm) {
        return undefined;
    }

    const named = db
        .prepare(
            `SELECT ${SELECT_COLUMNS} FROM "Tag"
              WHERE "domain" = ? AND "kind" = ? AND "nameNorm" = ? AND "ownerId" IS ?`
        )
        .get(domain, kind, nameNorm, ownerId) as TagRow | undefined;

    if (named) {
        return { tag: named, via: "name" };
    }

    const aliased = db
        .prepare(
            `SELECT t."id", t."kind", t."name", t."nameNorm", t."colorKey", t."description",
                    t."ownerId", t."createdById", t."domain", t."unnamed"
               FROM "TagAlias" a
               JOIN "Tag" t ON t."id" = a."tagId"
              WHERE a."nameNorm" = ? AND t."domain" = ? AND t."kind" = ? AND t."ownerId" IS ?
              LIMIT 1`
        )
        .get(nameNorm, domain, kind, ownerId) as TagRow | undefined;

    return aliased ? { tag: aliased, via: "alias" } : undefined;
};

/**
 * The tag a typed name means to one person (§6 "One keyword box"): their own, else the library's.
 *
 * Their own first, because it is the one they made; somebody with a private "beach" beside the
 * library's means theirs until they say otherwise.
 */
export const resolveForViewer = (
    domain: DomainKind,
    kind: string,
    name: string,
    userId: string
): ResolvedName | undefined =>
    (allowsPrivate(kind) ? resolveName(domain, kind, name, userId) : undefined) ??
    resolveName(domain, kind, name, null);

/**
 * `resolveForViewer`, coining the tag when nobody has it: privately where the facet allows it, so
 * that nothing is published by being typed. Sharing it is `publishTag`, on its own.
 */
export const ensureForViewer = (
    domain: DomainKind,
    kind: string,
    name: string,
    userId: string
): { id: string; ownerId: TagOwner } => {
    const known = resolveForViewer(domain, kind, name, userId);

    if (known) {
        return { id: known.tag.id, ownerId: known.tag.ownerId };
    }

    const ownerId = allowsPrivate(kind) ? userId : null;

    return { id: ensureTag(domain, kind, name, ownerId, userId), ownerId };
};

/**
 * Why a name cannot be given to a tag: somebody else in its vocabulary already answers to it.
 *
 * Shared by every write that introduces a name, so the refusal reads the same whichever box it
 * came from. A clash with another tag's *name* is a merge in disguise and says so; a clash with
 * an alias names the tag that holds it, because that is the one somebody has to go and edit.
 */
export const nameTakenMessage = (clash: ResolvedName, typed: string): string =>
    clash.via === "alias"
        ? `"${typed.trim()}" is already an alias of ${clash.tag.name}`
        : `A ${clash.tag.kind} tag named "${clash.tag.name}" already exists — merge instead`;

/**
 * The scope a write addresses, as the owner column spells it (§6).
 *
 * `null` is the public vocabulary, an id is that person's own. Named rather than passed as a
 * bare nullable string because every function below takes one and the two readings -- "the
 * library" and "nobody in particular" -- look identical at a call site otherwise.
 */
export type TagOwner = string | null;

/**
 * Which vocabulary a list reads: one system's, or everything one person can see (§6 "One keyword
 * box") -- the library's and their own, each row saying which by its `ownerId`.
 */
export type TagVocabulary = TagOwner | { viewer: string };

/** What a vocabulary binds as `:owner` for `inVocabulary`. */
export const vocabularyOwner = (vocabulary: TagVocabulary): TagOwner =>
    vocabulary !== null && typeof vocabulary === "object" ? vocabulary.viewer : vocabulary;

/**
 * That an owner column is in a vocabulary, bound as `:owner`. The column is a tag's `ownerId` or
 * an assignment's `userId`: the two always agree (`assertScopeMatches`).
 */
export const inVocabulary = (column: string, vocabulary: TagVocabulary): string =>
    vocabulary !== null && typeof vocabulary === "object"
        ? `(${column} IS NULL OR ${column} = :owner)`
        : `${column} IS :owner`;

/**
 * Refuses an assignment that would cross the two systems (§6).
 *
 * A private tag assigned publicly would publish a name its owner chose to keep; a public tag
 * assigned privately would be a second, invisible meaning for a shared chip. Both used to be
 * expressible and neither was ever wanted, so the pairing is exact: `MediaTag.userId` always
 * equals `Tag.ownerId`.
 *
 * Enforced here rather than by a constraint because it spans two tables -- a CHECK cannot see
 * it, and a trigger would fire on a hot write path to restate what this one function already
 * guarantees. Every write to `MediaTag` in the app goes through `assign` or `replaceFacet`.
 */
/**
 * Refuses a private tag in a facet that cannot have one (§6).
 *
 * Only `tag` can be private: the other facets record what an item *is* rather than what one
 * person thinks of it. Enforced here rather than left to the boxes, because "not offered" is
 * not a rule -- a bulk apply, a hand-written request or a future scraper all reach `ensureTag`
 * with a `kind` of their own choosing.
 */
const assertPrivatable = (kind: string, ownerId: TagOwner): void => {
    if (ownerId !== null && !allowsPrivate(kind)) {
        throw new Error(`A ${kind} cannot be private — only tags can`);
    }
};

/**
 * The room an item is in: its library's (§21), by the original file `listRootId` follows. Null
 * for an item with no original left to say.
 */
const mediaDomain = (mediaId: string): string | null =>
    (
        db
            .prepare(
                `SELECT r."domain" FROM "Media" m JOIN "MediaRoot" r ON r."id" = m."listRootId"
                  WHERE m."id" = ?`
            )
            .get(mediaId) as { domain: string } | undefined
    )?.domain ?? null;

/**
 * Refuses an assignment across rooms (§21): a Cellar name on a Parlour item would put it in the
 * Parlour's filter panel and on its people pages. One indexed read beside the tag's, on a write
 * path that already reads the tag. An item whose original is gone has no room to compare and is
 * let through, as it was before rooms existed.
 */
const assertSameDomain = (tagDomain: string, mediaId: string): void => {
    const itemDomain = mediaDomain(mediaId);

    if (itemDomain !== null && itemDomain !== tagDomain) {
        throw new ValidationError("That tag belongs to another room's vocabulary");
    }
};

const assertScopeMatches = (tagId: string, userId: TagOwner, mediaId?: string): void => {
    const tag = db.prepare(`SELECT "ownerId", "domain" FROM "Tag" WHERE "id" = ?`).get(tagId) as
        { ownerId: string | null; domain: string } | undefined;

    if (!tag) {
        throw new Error(`No such tag: ${tagId}`);
    }

    if (mediaId !== undefined) {
        assertSameDomain(tag.domain, mediaId);
    }

    if ((tag.ownerId ?? null) !== (userId ?? null)) {
        throw new Error(
            tag.ownerId === null
                ? "A public tag cannot be assigned privately"
                : "A private tag cannot be assigned to anybody but its owner"
        );
    }
};

/**
 * Finds or creates a tag, returning its id.
 *
 * `ON CONFLICT DO UPDATE` rather than `DO NOTHING` so the statement always returns a row.
 * With `DO NOTHING` a concurrent create yields no `RETURNING` row and the caller has to
 * re-query, which is a race it will get wrong under exactly the conditions that produced it.
 *
 * The update is deliberately a no-op assignment: an existing tag keeps the name it already
 * has, so tagging something "JANE DOE" does not rewrite the display name everyone else sees.
 */
/**
 * `ownerId` has no default, deliberately.
 *
 * It used to default to `null`, which is the public vocabulary -- safe while only an
 * administrator could reach this, and a silent publish the moment anybody can. Omission is now
 * a compile error rather than a decision nobody made.
 */
export const ensureTag = (
    /** The room whose vocabulary it is coined in (§21). */
    domain: DomainKind,
    kind: string,
    name: string,
    ownerId: TagOwner,
    /**
     * Who coined it, recorded only when this call is what creates the row.
     *
     * The conflict branch leaves it alone for the same reason it leaves the display name
     * alone: the tag already existed, and the second person to type "beach" did not coin it.
     */
    createdById: string | null,
    colorKey?: string | null
): string => {
    const trimmed = name.trim();
    const nameNorm = normalizeName(trimmed);

    if (!nameNorm) {
        throw new Error("A tag name must contain at least one letter or digit");
    }

    assertPrivatable(kind, ownerId);

    /**
     * A name that is one of a tag's aliases means that tag (§5b "Aliases").
     *
     * Checked here rather than by each caller because every path that turns typing into a tag
     * arrives here -- the item editor, both bulk applies, and whatever parser or scraper comes
     * next. Typing "Jane Smith" tags Jane Doe everywhere at once, or nowhere reliably.
     *
     * Only aliases need asking about: a match on the name itself is the conflict branch below.
     */
    const aliased = db
        .prepare(
            `SELECT a."tagId" FROM "TagAlias" a
               JOIN "Tag" t ON t."id" = a."tagId"
              WHERE a."nameNorm" = ? AND t."domain" = ? AND t."kind" = ? AND t."ownerId" IS ?
              LIMIT 1`
        )
        .get(nameNorm, domain, kind, ownerId) as { tagId: string } | undefined;

    if (aliased) {
        return aliased.tagId;
    }

    /**
     * Two conflict targets, because the uniqueness is two partial indexes.
     *
     * `ON CONFLICT("kind", "nameNorm")` no longer names anything: there is no such
     * constraint now, and a bare `ON CONFLICT` would catch the wrong one of the two.
     * Naming the index's own predicate is what makes SQLite pick the right one.
     */
    const conflict =
        ownerId === null
            ? `ON CONFLICT("domain", "kind", "nameNorm") WHERE "ownerId" IS NULL`
            : `ON CONFLICT("domain", "kind", "nameNorm", "ownerId") WHERE "ownerId" IS NOT NULL`;

    const row = db
        .prepare(
            `INSERT INTO "Tag"
                ("id", "domain", "kind", "name", "nameNorm", "colorKey", "ownerId",
                 "createdById", "updatedAt")
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ${conflict}
             DO UPDATE SET "updatedAt" = "Tag"."updatedAt"
             RETURNING "id"`
        )
        .get(
            randomUUID(),
            domain,
            kind,
            trimmed,
            nameNorm,
            colorKey ?? null,
            ownerId,
            createdById
        ) as { id: string };

    return row.id;
};

/**
 * Coins a performer nobody can name yet, under the room's next label (§6 "Mystery performers").
 *
 * The number comes from a counter, not from the tags: one named, merged or deleted since must not
 * hand its number to somebody else. A label somebody typed for themselves is stepped over.
 */
export const coinMysteryPerformer = (domain: DomainKind, createdById: string): string =>
    db.transaction((): string => {
        const last = settingRepo.get<Partial<Record<DomainKind, number>>>(
            SETTING_KEYS.mysteryNumbers,
            {}
        );
        let number = (last[domain] ?? 0) + 1;

        while (resolveName(domain, "performer", mysteryLabel(domain, number), null)) {
            number += 1;
        }

        settingRepo.set(SETTING_KEYS.mysteryNumbers, { ...last, [domain]: number });

        const tagId = ensureTag(
            domain,
            "performer",
            mysteryLabel(domain, number),
            null,
            createdById
        );

        updateTag(tagId, { unnamed: true });

        return tagId;
    })();

export const updateTag = (
    tagId: string,
    changes: {
        name?: string;
        /**
         * Moves the tag to another facet, assignments and aliases with it -- they hang off the
         * tag rather than naming a facet, so one column is the whole move.
         */
        kind?: string;
        colorKey?: string | null;
        description?: string | null;
        /** Whether the name is only a label (§6 "Mystery performers"). Performers only. */
        unnamed?: boolean;
    }
): void => {
    const sets: string[] = [];
    const params: unknown[] = [];

    if (changes.kind !== undefined) {
        const tag = findById(tagId);

        if (!tag) {
            throw new Error(`No such tag: ${tagId}`);
        }

        // A private tag moved to `performer` would be a private performer by the back door --
        // the same hole `setScope` closes from the other side (§6).
        assertPrivatable(changes.kind, tag.ownerId);

        dropForKind(tagId, changes.kind);

        sets.push(`"kind" = ?`);
        params.push(changes.kind);
    }

    if (changes.name !== undefined) {
        const trimmed = changes.name.trim();
        const nameNorm = normalizeName(trimmed);

        if (!nameNorm) {
            throw new Error("A tag name must contain at least one letter or digit");
        }

        // Both columns move together. Letting them drift means a rename stops matching
        // during filename parsing while still displaying correctly, which is invisible.
        sets.push(`"name" = ?`, `"nameNorm" = ?`);
        params.push(trimmed, nameNorm);
    }

    if (changes.colorKey !== undefined) {
        sets.push(`"colorKey" = ?`);
        params.push(changes.colorKey);
    }

    if (changes.description !== undefined) {
        sets.push(`"description" = ?`);
        params.push(changes.description);
    }

    // Only a performer can be unnamed, so a move to another facet clears the mark.
    if (changes.kind !== undefined && changes.kind !== "performer") {
        sets.push(`"unnamed" = NULL`);
    } else if (changes.unnamed !== undefined) {
        sets.push(`"unnamed" = ?`);
        params.push(changes.unnamed ? 1 : null);
    }

    if (sets.length === 0) {
        return;
    }

    sets.push(`"updatedAt" = CURRENT_TIMESTAMP`);
    params.push(tagId);

    db.transaction(() => {
        db.prepare(`UPDATE "Tag" SET ${sets.join(", ")} WHERE "id" = ?`).run(...params);

        // Honors go when the tag leaves the kinds that can have them (§6 "Honors"); left in place
        // they would sit where nothing shows or removes them. The heart stays.
        if (changes.kind !== undefined && !canHonor(changes.kind)) {
            db.prepare(
                `UPDATE "UserTag" SET "honored" = NULL, "honoredAt" = NULL
                  WHERE "tagId" = ? AND "honored" IS NOT NULL`
            ).run(tagId);
        }
    })();
};

/**
 * Every library-wide tag name and alias, keyed by its squashed form (§5c "Word boundaries").
 *
 * The dictionary the index stage finds names in glued words with: `auntmargaret` is a known
 * name because somebody filed something under "Aunt Margaret".
 *
 * **Public tags only.** What this finds is written into the shared search document, and a
 * private tag's name there would let everybody find items by somebody else's private vocabulary.
 * **One room's** (§21): a Cellar name must not split a Parlour filename into words.
 */
export const publicNameVocabulary = (domain: string): Map<string, string> => {
    const rows = db
        .prepare(
            `SELECT "nameNorm" FROM "Tag" WHERE "ownerId" IS NULL AND "domain" = :domain AND "unnamed" IS NULL
             UNION
             SELECT a."nameNorm" FROM "TagAlias" a JOIN "Tag" t ON t."id" = a."tagId"
              WHERE t."ownerId" IS NULL AND t."domain" = :domain AND t."unnamed" IS NULL`
        )
        .pluck()
        .all({ domain }) as string[];

    return new Map(rows.map((nameNorm) => [squashName(nameNorm), nameNorm]));
};

/**
 * A tag's aliases, for a set of tags at once.
 *
 * Keyed by tag rather than returned flat, because every caller holds a list of tags and wants
 * each one's names beside it: the search index for one item's tags, a single read for one.
 */
export const aliasesByTag = (tagIds: string[]): Map<string, string[]> => {
    const byTag = new Map<string, string[]>(tagIds.map((id) => [id, []]));

    if (tagIds.length === 0) {
        return byTag;
    }

    const rows = db
        .prepare(
            `SELECT "tagId", "name" FROM "TagAlias"
              WHERE "tagId" IN (SELECT value FROM json_each(?))
              ORDER BY "name" COLLATE NOCASE`
        )
        .all(JSON.stringify(tagIds)) as { tagId: string; name: string }[];

    for (const row of rows) {
        byTag.get(row.tagId)?.push(row.name);
    }

    return byTag;
};

/**
 * Replaces a tag's aliases with exactly these names (§5b "Aliases").
 *
 * The whole set rather than add and remove, because the screen edits the set: one list of
 * chips, saved together with the name, so a swap -- the married name becoming the name and the
 * maiden name an alias -- is one write and never a moment where either name means nothing.
 *
 * Names that normalise to the tag's own name are dropped rather than refused. That is what makes
 * renaming onto an alias work: the alias became the name, and there is nothing left for it to
 * say. Rows that survive keep their id and `createdById`; only the spelling is refreshed.
 *
 * **The one-name rule is enforced here.** Within a vocabulary a normalised name belongs to at
 * most one tag, as a name or an alias, because `ensureTag` has to know which tag a typed name
 * means. It spans two tables, so it cannot be a constraint -- the same trade-off the ownership
 * pairing above makes. Better-sqlite3 is synchronous and the worker never writes tags, so the
 * check and the write inside one transaction cannot be interleaved.
 */
export const setAliases = (tagId: string, names: string[], createdById: string | null): void =>
    db.transaction((): void => {
        const tag = findById(tagId);

        if (!tag) {
            throw new Error(`No such tag: ${tagId}`);
        }

        const wanted = new Map<string, string>();

        for (const name of names) {
            const trimmed = name.trim();
            const nameNorm = normalizeName(trimmed);

            if (!nameNorm) {
                throw new ValidationError("An alias must contain at least one letter or digit");
            }

            if (nameNorm === tag.nameNorm || wanted.has(nameNorm)) {
                continue;
            }

            const clash = resolveName(tag.domain, tag.kind, trimmed, tag.ownerId);

            if (clash && clash.tag.id !== tagId) {
                throw new ConflictError(nameTakenMessage(clash, trimmed));
            }

            wanted.set(nameNorm, trimmed);
        }

        db.prepare(
            `DELETE FROM "TagAlias"
              WHERE "tagId" = ? AND "nameNorm" NOT IN (SELECT value FROM json_each(?))`
        ).run(tagId, JSON.stringify([...wanted.keys()]));

        const upsert = db.prepare(
            `INSERT INTO "TagAlias" ("id", "tagId", "name", "nameNorm", "createdById")
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT ("tagId", "nameNorm") DO UPDATE SET "name" = excluded."name"`
        );

        for (const [nameNorm, name] of wanted) {
            upsert.run(randomUUID(), tagId, name, nameNorm, createdById);
        }
    })();

/**
 * Drops a tag's aliases that another tag in the destination vocabulary already answers to.
 *
 * Run before a tag moves between the two systems (§6), because the one-name rule is per
 * vocabulary: an alias that was unique among your private tags can be the library's name for
 * something else. The move is the owner's decision and should not fail over a nickname, so the
 * clashing aliases go and the count is reported instead.
 *
 * `intoTagId` is the tag being folded into, when publishing onto a name the library already
 * has. Aliases it already answers to -- as its name or one of its own -- are removed without
 * being counted: nothing is lost, the destination says them already.
 */
export const dropClashingAliases = (
    tagId: string,
    owner: TagOwner,
    intoTagId: string | null = null
): number => {
    const tag = findById(tagId);

    if (!tag) {
        throw new Error(`No such tag: ${tagId}`);
    }

    if (intoTagId) {
        db.prepare(
            `DELETE FROM "TagAlias"
              WHERE "tagId" = :tagId
                AND ("nameNorm" = (SELECT "nameNorm" FROM "Tag" WHERE "id" = :into)
                     OR "nameNorm" IN (SELECT "nameNorm" FROM "TagAlias" WHERE "tagId" = :into))`
        ).run({ tagId, into: intoTagId });
    }

    return db
        .prepare(
            `DELETE FROM "TagAlias"
              WHERE "tagId" = :tagId
                AND EXISTS (
                    SELECT 1 FROM "Tag" t
                     WHERE t."domain" = :domain AND t."kind" = :kind AND t."ownerId" IS :owner
                       AND t."id" <> :tagId AND t."id" IS NOT :into
                       AND (t."nameNorm" = "TagAlias"."nameNorm"
                            OR EXISTS (SELECT 1 FROM "TagAlias" other
                                        WHERE other."tagId" = t."id"
                                          AND other."nameNorm" = "TagAlias"."nameNorm")))`
        )
        .run({ tagId, domain: tag.domain, kind: tag.kind, owner, into: intoTagId }).changes;
};

export const removeTag = (tagId: string): void => {
    // MediaTag cascades, so this also drops every assignment.
    db.prepare(`DELETE FROM "Tag" WHERE "id" = ?`).run(tagId);
};

/**
 * Folds one tag into another, keeping every assignment.
 *
 * The real use is cleanup: the same performer arriving as "Jane Doe" and "Jane Smith" because
 * she changed her name, or a stray spelling beside the canonical one. A delete-and-retag would
 * lose the assignments, so the links are repointed first.
 *
 * `OR IGNORE` covers items that already carry both tags — the unique indexes would otherwise
 * abort the whole merge partway through, on exactly the duplicates that motivated it.
 *
 * **The source's other names come along** (§5b "Aliases"). Its aliases move to the target, and
 * with `keepAlias` its own name becomes one too -- otherwise the next person to type it coins
 * the duplicate the merge just removed. Neither can clash: both tags are in one vocabulary, so
 * the one-name rule already kept everything the source answers to apart from the target's.
 */
/**
 * Moves people's own marks on one tag onto another that replaces it (§6 "Favourite tags").
 *
 * A favourite of a misspelt performer is a favourite of the performer, so it follows the merge
 * rather than vanishing with the source's cascade. Somebody with a row on both keeps a mark
 * either one carried -- a favourite on one side and an unfavourited row on the other is still a
 * favourite, dated by the earlier heart; a recent pick of either is one of the survivor, dated by
 * the later. The source's rows go with its delete.
 */
const carryUserMarks = (fromTagId: string, toTagId: string): void => {
    db.prepare(
        `INSERT INTO "UserTag"
             ("userId", "tagId", "favorite", "favoritedAt", "honored", "honoredAt", "pickedAt",
              "updatedAt")
         SELECT "userId", ?, "favorite", "favoritedAt", "honored", "honoredAt", "pickedAt",
                "updatedAt"
           FROM "UserTag" WHERE "tagId" = ?
         ON CONFLICT("userId", "tagId")
         DO UPDATE SET "favorite" = coalesce("UserTag"."favorite", excluded."favorite"),
                       "favoritedAt" = CASE
                           WHEN "UserTag"."favoritedAt" IS NULL THEN excluded."favoritedAt"
                           WHEN excluded."favoritedAt" IS NULL THEN "UserTag"."favoritedAt"
                           ELSE min("UserTag"."favoritedAt", excluded."favoritedAt")
                       END,
                       -- Honors on either side stand, as the heart does.
                       "honored" = coalesce("UserTag"."honored", excluded."honored"),
                       "honoredAt" = CASE
                           WHEN "UserTag"."honoredAt" IS NULL THEN excluded."honoredAt"
                           WHEN excluded."honoredAt" IS NULL THEN "UserTag"."honoredAt"
                           ELSE min("UserTag"."honoredAt", excluded."honoredAt")
                       END,
                       -- The later pick: either was a pick of this performer.
                       "pickedAt" = CASE
                           WHEN "UserTag"."pickedAt" IS NULL THEN excluded."pickedAt"
                           WHEN excluded."pickedAt" IS NULL THEN "UserTag"."pickedAt"
                           ELSE max("UserTag"."pickedAt", excluded."pickedAt")
                       END`
    ).run(toTagId, fromTagId);
};

/**
 * Moves a chosen picture onto the tag that replaces it (§6 "A tag's picture"), unless that tag has
 * a chosen one of its own. The automatic one goes with the source's cascade: it was read from the
 * source's faces, and the job reads the survivor's again.
 */
const carryPicture = (fromTagId: string, toTagId: string): void => {
    db.prepare(
        `UPDATE OR IGNORE "TagPicture" SET "tagId" = ? WHERE "tagId" = ? AND "source" = 'user'`
    ).run(toTagId, fromTagId);
};

/**
 * What people said about faces and names, moved from a tag merged away to the one it joins (§5f
 * "Corrections stick"). Without it the source's delete took its confirmations (`SET NULL`) and
 * its refusals (`CASCADE`) with it — and a merge is exactly how a performer filed under two
 * names is put right. A face the target already had confirmed keeps no refusal for it.
 */
const carryFaceDecisions = (sourceTagId: string, targetTagId: string): void => {
    db.prepare(`UPDATE "Face" SET "tagId" = ? WHERE "tagId" = ?`).run(targetTagId, sourceTagId);
    db.prepare(
        `INSERT OR IGNORE INTO "FaceRefusal"
             ("faceId", "tagId", "decidedByUserId", "decidedAt", "how", "decisionId")
         SELECT "faceId", ?, "decidedByUserId", "decidedAt", "how", "decisionId"
           FROM "FaceRefusal" WHERE "tagId" = ?`
    ).run(targetTagId, sourceTagId);
    db.prepare(
        `DELETE FROM "FaceRefusal"
          WHERE "tagId" = ? AND "faceId" IN (SELECT "id" FROM "Face" WHERE "tagId" = ?)`
    ).run(targetTagId, targetTagId);
    db.prepare(
        `INSERT OR IGNORE INTO "FaceSetAside"
             ("faceId", "tagId", "decidedByUserId", "decidedAt", "decisionId")
         SELECT "faceId", ?, "decidedByUserId", "decidedAt", "decisionId"
           FROM "FaceSetAside" WHERE "tagId" = ?`
    ).run(targetTagId, sourceTagId);
    db.prepare(
        `INSERT OR IGNORE INTO "PerformerNoFace" ("tagId", "decidedByUserId", "decidedAt")
         SELECT ?, "decidedByUserId", "decidedAt" FROM "PerformerNoFace" WHERE "tagId" = ?`
    ).run(targetTagId, sourceTagId);
    db.prepare(
        `INSERT OR IGNORE INTO "ItemRefusal" ("tagId", "mediaId", "decidedByUserId", "decidedAt", "decisionId")
         SELECT ?, "mediaId", "decidedByUserId", "decidedAt", "decisionId"
           FROM "ItemRefusal" WHERE "tagId" = ?`
    ).run(targetTagId, sourceTagId);
    // The decisions about them are the target's now: History lists them under its name.
    db.prepare(`UPDATE "FaceDecision" SET "tagId" = ? WHERE "tagId" = ?`).run(
        targetTagId,
        sourceTagId
    );
};

/**
 * Refuses folding a tag into one from another room (§21). The Parlour's "Jane" and the Cellar's
 * are two people, and a merge would put one room's items under the other's name.
 */
const assertOneRoom = (fromTagId: string, toTagId: string): void => {
    const rooms = db
        .prepare(`SELECT DISTINCT "domain" FROM "Tag" WHERE "id" IN (?, ?)`)
        .pluck()
        .all(fromTagId, toTagId);

    if (rooms.length > 1) {
        throw new ValidationError("Tags in different rooms cannot be merged");
    }
};

export const mergeTags = (
    sourceTagId: string,
    targetTagId: string,
    options: { keepAlias?: boolean; createdById?: string | null } = {}
): number =>
    db.transaction((): number => {
        if (sourceTagId === targetTagId) {
            return 0;
        }

        assertOneRoom(sourceTagId, targetTagId);

        // A label is never kept beside a name (§6 "Mystery performers"): folded into somebody it
        // goes, and somebody folded into one gives them their name.
        const source = findById(sourceTagId);
        const target = findById(targetTagId);
        const names = target?.unnamed && source && !source.unnamed ? source.name : null;
        const keepAlias = options.keepAlias && !source?.unnamed && names === null;

        const moved = db
            .prepare(`UPDATE OR IGNORE "MediaTag" SET "tagId" = ? WHERE "tagId" = ?`)
            .run(targetTagId, sourceTagId).changes;

        // Clips carry the same vocabulary (§14d), so they follow the merge too. A clip already
        // carrying both keeps the target; its duplicate goes with the source's cascade.
        db.prepare(`UPDATE OR IGNORE "ClipTag" SET "tagId" = ? WHERE "tagId" = ?`).run(
            targetTagId,
            sourceTagId
        );

        // `OR IGNORE` for data written before the rule existed; the duplicate goes with the
        // source's cascade, and the target already answers to it.
        db.prepare(`UPDATE OR IGNORE "TagAlias" SET "tagId" = ? WHERE "tagId" = ?`).run(
            targetTagId,
            sourceTagId
        );

        if (keepAlias) {
            db.prepare(
                `INSERT INTO "TagAlias" ("id", "tagId", "name", "nameNorm", "createdById")
                 SELECT ?, ?, "name", "nameNorm", ? FROM "Tag" WHERE "id" = ?`
            ).run(randomUUID(), targetTagId, options.createdById ?? null, sourceTagId);
        }

        carryUserMarks(sourceTagId, targetTagId);
        carryPicture(sourceTagId, targetTagId);
        carryLinks(sourceTagId, targetTagId);
        carryKeywords(sourceTagId, targetTagId);
        carryFaceDecisions(sourceTagId, targetTagId);

        db.prepare(`DELETE FROM "Tag" WHERE "id" = ?`).run(sourceTagId);

        // After the delete, which frees the name.
        if (names !== null) {
            updateTag(targetTagId, { name: names, unnamed: false });
        }

        return moved;
    })();

export interface SharedTagsRow {
    mediaId: string;
    performer: number;
    source: number;
    keyword: number;
}

/**
 * Items of one kind that share tags with `mediaId`, and how many of each facet (§5e "The jump
 * and the neighbourhood"): the tag half of a neighbourhood.
 *
 * Only the tags this viewer can see count -- the library's and their own -- and only items the
 * grid would show them: listable, in their libraries, not hidden. Each tag is counted once per
 * item, so a tag carried both publicly and privately is not two things in common.
 */
export const sharingTags = (
    mediaId: string,
    kind: string,
    userId: string,
    rootIds: string[]
): SharedTagsRow[] => {
    if (rootIds.length === 0) return [];

    const roots = rootIds.map(() => "?").join(", ");

    return db
        .prepare(
            `SELECT shared."mediaId",
                    sum(shared."kind" = 'performer') AS "performer",
                    sum(shared."kind" = 'source') AS "source",
                    sum(shared."kind" = 'tag') AS "keyword"
               FROM (SELECT DISTINCT other."mediaId", t."id", t."kind"
                       FROM "MediaTag" mine
                       JOIN "Tag" t ON t."id" = mine."tagId"
                       JOIN "MediaTag" other ON other."tagId" = mine."tagId"
                      WHERE mine."mediaId" = ?
                        AND other."mediaId" <> mine."mediaId"
                        AND (t."ownerId" IS NULL OR t."ownerId" = ?)
                        AND (mine."userId" IS NULL OR mine."userId" = ?)
                        AND (other."userId" IS NULL OR other."userId" = ?)) shared
               JOIN "Media" m ON m."id" = shared."mediaId"
              WHERE m."listable" = 1 AND m."kind" = ? AND m."listRootId" IN (${roots})
                AND ${notHiddenSql('shared."mediaId"', "?")}
              GROUP BY shared."mediaId"`
        )
        .all(mediaId, userId, userId, userId, kind, ...rootIds, userId) as SharedTagsRow[];
};

/**
 * Every tag of a facet, with how many items carry it.
 *
 * `LEFT JOIN` so a tag with no items still appears — a freshly created or newly emptied tag
 * that vanishes from the management list looks like the delete silently failed.
 */
/**
 * One facet's tags, as this viewer can see them.
 *
 * The library's vocabulary plus their own, and the count is what *they* can see too:
 * one system's, named by `owner`. Counts are that system's too: a public tag's count is the
 * library's and therefore the same for everybody, and a private tag is counted against its
 * owner's own use of it.
 */
export const listByKind = (
    /** The room whose vocabulary to list (§21). */
    domain: DomainKind,
    kind: string,
    /**
     * Which vocabulary to list (§6): for a tag box, `{ viewer }`, since what is typed there
     * resolves in both.
     */
    owner: TagVocabulary,
    limit = 500
): TagWithCountRow[] =>
    db
        .prepare(
            `SELECT t."id", t."kind", t."name", t."nameNorm", t."colorKey", t."description",
                    t."ownerId", t."createdById", t."unnamed", u."displayName" AS "createdBy",
                    count(m."id") AS "mediaCount", ${ALIASES_COLUMN}
               FROM "Tag" t
               LEFT JOIN "MediaTag" mt ON mt."tagId" = t."id"
               -- Only items the library would actually show. Counting the raw assignments
               -- includes trashed and archived ones, so a tag advertising 412 leads to a grid
               -- of 380 and the panel looks broken rather than stale.
               LEFT JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1
               LEFT JOIN "User" u ON u."id" = t."createdById"
              WHERE t."domain" = :domain AND t."kind" = :kind
                AND ${inVocabulary('t."ownerId"', owner)}
              GROUP BY t."id"
              ORDER BY "mediaCount" DESC, t."name" COLLATE NOCASE, t."ownerId"
              LIMIT :limit`
        )
        .all({ domain, kind, owner: vocabularyOwner(owner), limit })
        .map((row) => parseAliases(row as WithAliasesJson<TagWithCountRow>));

/**
 * A vocabulary's names in a facet that match what somebody is typing (§5b "One rule for names").
 *
 * The whole vocabulary is searched, by the server's rule (`tagSearchCondition`): the tag box used
 * to filter the 500 most-used names in the browser, so a rare name — the kind somebody types in
 * full precisely because it is rare — was never offered, and the box invited a duplicate of it.
 * `near` says the typo fallback answered: nothing matched as typed, and these are close spellings.
 * Ordering by how well each name matches is the caller's (`orderTagMatches`), over these rows in
 * count order.
 */
export const searchByKind = (
    domain: DomainKind,
    kind: string,
    owner: TagVocabulary,
    search: string,
    limit: number
): { rows: TagWithCountRow[]; near: boolean; alike: TagWithCountRow[] } => {
    const condition = tagSearchCondition(search, { domain, owner, kind });

    if (!condition) {
        return { rows: [], near: false, alike: [] };
    }

    const matching = (sql: string, params: Record<string, unknown>): TagWithCountRow[] =>
        db
            .prepare(
                `SELECT t."id", t."kind", t."name", t."nameNorm", t."colorKey", t."description",
                    t."ownerId", t."createdById", t."unnamed", u."displayName" AS "createdBy",
                    count(m."id") AS "mediaCount", ${ALIASES_COLUMN}
               FROM "Tag" t
               LEFT JOIN "MediaTag" mt ON mt."tagId" = t."id"
               LEFT JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1
               LEFT JOIN "User" u ON u."id" = t."createdById"
              WHERE t."domain" = :domain AND t."kind" = :kind
                AND ${inVocabulary('t."ownerId"', owner)}
                AND ${sql}
              GROUP BY t."id"
              ORDER BY "mediaCount" DESC, t."name" COLLATE NOCASE, t."ownerId"
              LIMIT :limit`
            )
            .all({ domain, kind, owner: vocabularyOwner(owner), limit, ...params })
            .map((row) => parseAliases(row as WithAliasesJson<TagWithCountRow>));

    const near = "typoIds" in condition.params;
    const rows = matching(condition.sql, condition.params);
    const lookalikes = kind === "performer" ? performersAlike(domain, search) : [];
    const matched = new Set(near ? [] : rows.map((row) => row.id));
    const ids = lookalikes.filter((id) => !matched.has(id));
    const alike =
        ids.length === 0
            ? []
            : matching(`t."id" IN (SELECT value FROM json_each(:alikeIds))`, {
                  alikeIds: JSON.stringify(ids),
              });

    return { rows: rows.filter((row) => !ids.includes(row.id)), near, alike };
};

/**
 * The library's performers whose name, or an alias, is the typed one but for a handle's trimmings
 * (§5f "Names alike"): the same core exactly, which on the production library is never somebody
 * else. Those only known by a label have no name to be like.
 */
const performersAlike = (domain: DomainKind, typed: string): string[] => {
    const core = nameCore(typed);

    if (core === null) return [];

    const names = db
        .prepare(
            `SELECT t."id", t."nameNorm" FROM "Tag" t
              WHERE t."domain" = :domain AND t."kind" = 'performer' AND t."ownerId" IS NULL
                AND t."unnamed" IS NULL
             UNION ALL
             SELECT t."id", a."nameNorm" FROM "TagAlias" a JOIN "Tag" t ON t."id" = a."tagId"
              WHERE t."domain" = :domain AND t."kind" = 'performer' AND t."ownerId" IS NULL
                AND t."unnamed" IS NULL`
        )
        .all({ domain }) as { id: string; nameNorm: string }[];

    return [
        ...new Set(names.filter((row) => nameCore(row.nameNorm) === core).map((row) => row.id)),
    ];
};

/**
 * The conditions `listFacetValues` filters the vocabulary by.
 *
 * Its own function so the list and its per-facet `total` cannot be built from different
 * conditions -- that produced "showing 20 of 19" when they were two queries.
 */
const facetValueFilters = (
    options: Omit<FacetValueOptions, "limit">
): { where: string[]; params: Record<string, unknown> } => {
    const where = [`t."domain" = :domain`, inVocabulary('t."ownerId"', options.owner)];
    const params: Record<string, unknown> = {
        domain: options.domain,
        owner: vocabularyOwner(options.owner),
    };

    if (options.kind) {
        where.push(`t."kind" = :kind`);
        params.kind = options.kind;
    }

    if (options.search) {
        const condition = tagSearchCondition(options.search, {
            domain: options.domain,
            owner: options.owner,
            kind: options.kind,
        });

        if (condition) {
            where.push(condition.sql);
            Object.assign(params, condition.params);
        }
    }

    return { where, params };
};

export interface FacetValueRow {
    tagId: string;
    kind: string;
    name: string;
    colorKey: string | null;
    /** Somebody's own tag rather than the library's (§6), 1 or null like every flag. */
    private: 1 | null;
    /**
     * How many listable items carry this tag across the library.
     *
     * The ordering key, and what the panel prints beside the name (§20 "Facets without
     * counts"). Library-wide on purpose: it is exact, it costs nothing extra here, it keeps a
     * chip from jumping position every time an unrelated filter moves, and it is the same
     * answer for every filter, so the web process can hold it for a while.
     */
    uses: number;
    /**
     * How many values this row's facet holds before the cap, so "show all" can say what "all"
     * is.
     *
     * The same on every row of a facet. It rides on the rows rather than coming from a query
     * of its own because that query was this one again -- the same join over every
     * assignment, grouped the same way -- and on the NAS a second pass over the tagging was a
     * second second.
     */
    total: number;
}

export interface FacetValueOptions {
    /** The room whose vocabulary to read (§21). */
    domain: DomainKind;
    /** Which vocabulary to read (§6). */
    owner: TagVocabulary;
    /** One facet only, for the expanded view. Every facet when absent. */
    kind?: string;
    /** Matched against the name or an alias, by `tagSearchCondition`. */
    search?: string;
    /** Values per facet, applied per kind rather than across the whole result. */
    limit: number;
}

/**
 * The values the filter panel may offer, per facet (§5c, §20).
 *
 * **Read from the vocabulary, not from the library.** The panel used to discover its values
 * by scanning the filtered media and grouping the tags it found, which is proportional to the
 * library and so had to be capped at a sample of candidates. The consequence was not a slow
 * panel but a wrong one: on a 14k-item library a keyword applied to a single video fell
 * outside the sample perhaps two times in three, and the chip for it simply did not exist.
 * Worse, the sample was not even stable — it was `LIMIT n` with no `ORDER BY`, so two queries
 * differing only in joins they never read disagreed about which values the library contained.
 *
 * Here the cost is proportional to the *vocabulary* and to how much has been tagged, which is
 * the thing being listed. Most items in a large library are never tagged at all, so this stays
 * small while the library does not.
 *
 * The join is inner on purpose: a tag nothing carries is not a filter, it is a row for the
 * vocabulary screen to tidy up. `listVocabulary` is the place that can see those.
 *
 * Counts are library-wide rather than restricted to the viewer's accessible roots. That is
 * honest while every user can reach every root, and has to be revisited when per-library
 * access lands — at which point this ordering key, and the total beside "show all", would
 * otherwise describe items the viewer cannot open.
 */
export const listFacetValues = (options: FacetValueOptions): FacetValueRow[] => {
    const { where, params } = facetValueFilters(options);

    return db
        .prepare(
            `SELECT "tagId", "kind", "name", "colorKey", "private", "uses", "total" FROM (
                 SELECT t."id" AS "tagId", t."kind", t."name", t."colorKey",
                        CASE WHEN t."ownerId" IS NOT NULL THEN 1 END AS "private",
                        count(m."id") AS "uses",
                        row_number() OVER (
                            PARTITION BY t."kind"
                            ORDER BY count(m."id") DESC, t."name" COLLATE NOCASE, t."ownerId"
                        ) AS "rank",
                        -- Counted over the grouped rows, before the cap below removes any.
                        count(*) OVER (PARTITION BY t."kind") AS "total"
                   FROM "Tag" t
                   JOIN "MediaTag" mt ON mt."tagId" = t."id"
                        AND ${inVocabulary('mt."userId"', options.owner)}
                   -- Only items the library would actually show. Counting raw assignments
                   -- includes trashed and archived ones, so a tag advertising 412 orders
                   -- itself above one with 380 that the grid would actually fill.
                   JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1
                  WHERE ${where.join(" AND ")}
                  GROUP BY t."id"
             )
             WHERE "rank" <= :limit
             ORDER BY "kind", "uses" DESC, "name" COLLATE NOCASE, "private"`
        )
        .all({ ...params, limit: options.limit }) as FacetValueRow[];
};

export interface ClipFacetOptions extends Omit<FacetValueOptions, "limit"> {
    /** Whose clips: the library lists a person's own and nobody else's (§14e). */
    userId: string;
    /** Libraries the viewer may reach in this room; `null` for all of them. */
    accessibleRootIds: string[] | null;
    /** A clip also counts as carrying its video's tags ("or its video", §14d). */
    orVideo: boolean;
}

/**
 * The filter panel's values for the Clips and All tabs: the tags the viewer's clips carry, each
 * with how many of those clips the pick would find (§14e "What a kind is").
 *
 * `listFacetValues` reads the item vocabulary through `MediaTag`, so a tag carried only by
 * clips -- most clip tags, since naming the moment is what clip tags are for -- was never
 * offered, and on the Clips tab there was nothing to pick. Scoped exactly as the Clips tab
 * lists clips (own, listable, not hidden, a library within reach), so the number beside a chip
 * is what picking it shows.
 *
 * Uncapped and uncached: a person has hundreds of clips, so this is a few hundred index probes
 * against the item vocabulary's full scan. The caller caps it with the rest.
 */
export const listClipFacetValues = (options: ClipFacetOptions): FacetValueRow[] => {
    const { where, params } = facetValueFilters(options);

    if (options.accessibleRootIds !== null && options.accessibleRootIds.length === 0) {
        return [];
    }

    const roots =
        options.accessibleRootIds === null
            ? ""
            : `AND m."listRootId" IN (SELECT value FROM json_each(:roots))`;
    const visible = `c."userId" = :userId AND m."listable" = 1 ${roots}
                     AND ${notHiddenSql('c."mediaId"')}`;

    return db
        .prepare(
            `WITH "carried" AS (
                 SELECT ct."tagId", c."id" AS "clipId"
                   FROM "Clip" c
                   JOIN "Media" m ON m."id" = c."mediaId"
                   JOIN "ClipTag" ct ON ct."clipId" = c."id"
                  WHERE ${visible}
                 UNION
                 SELECT mt."tagId", c."id"
                   FROM "Clip" c
                   JOIN "Media" m ON m."id" = c."mediaId"
                   JOIN "MediaTag" mt ON mt."mediaId" = c."mediaId"
                        AND ${inVocabulary('mt."userId"', options.owner)}
                  WHERE :orVideo = 1 AND ${visible}
             )
             SELECT "tagId", "kind", "name", "colorKey", "private", "uses",
                    count(*) OVER (PARTITION BY "kind") AS "total"
               FROM (
                 SELECT t."id" AS "tagId", t."kind", t."name", t."colorKey",
                        CASE WHEN t."ownerId" IS NOT NULL THEN 1 END AS "private",
                        count(DISTINCT ca."clipId") AS "uses"
                   FROM "carried" ca
                   JOIN "Tag" t ON t."id" = ca."tagId"
                  WHERE ${where.join(" AND ")}
                  GROUP BY t."id"
               )
              ORDER BY "kind", "uses" DESC, "name" COLLATE NOCASE, "private"`
        )
        .all({
            ...params,
            userId: options.userId,
            orVideo: options.orVideo ? 1 : 0,
            ...(options.accessibleRootIds === null
                ? {}
                : { roots: JSON.stringify(options.accessibleRootIds) }),
        }) as FacetValueRow[];
};

export interface VocabularyOptions {
    kind?: string;
    /** Matched against the name or an alias, by `tagSearchCondition`. */
    search?: string;
    limit: number;
    offset: number;
}

/**
 * A whole vocabulary, searched and paged, for the merge dialogue (§6).
 *
 * `listByKind` cannot back it: it pins one kind, has no offset and no total, and its limit
 * truncates the least-used tags first. Ordered by facet then name, because this is a list to
 * *find* a tag in.
 *
 * The count joins `listable`, so it matches the number of items clicking through will show.
 * Raw assignment counts include trashed and archived media, and a tag that promises 412 and
 * delivers 380 reads as broken data rather than as two different questions.
 */
export const listVocabulary = (
    domain: DomainKind,
    owner: TagVocabulary,
    options: VocabularyOptions
): { rows: TagWithCountRow[]; total: number } => {
    const where = [`t."domain" = :domain`, inVocabulary('t."ownerId"', owner)];
    const params: Record<string, unknown> = {
        domain,
        owner: vocabularyOwner(owner),
        limit: options.limit,
        offset: options.offset,
    };

    if (options.kind) {
        where.push(`t."kind" = :kind`);
        params.kind = options.kind;
    }

    if (options.search) {
        const condition = tagSearchCondition(options.search, {
            domain,
            owner,
            kind: options.kind,
        });

        if (condition) {
            where.push(condition.sql);
            Object.assign(params, condition.params);
        }
    }

    const rows = db
        .prepare(
            `SELECT t."id", t."kind", t."name", t."nameNorm", t."colorKey", t."description",
                    t."ownerId", t."createdById", t."unnamed", u."displayName" AS "createdBy",
                    count(m."id") AS "mediaCount", ${ALIASES_COLUMN}
               FROM "Tag" t
               LEFT JOIN "MediaTag" mt ON mt."tagId" = t."id"
               LEFT JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1
               LEFT JOIN "User" u ON u."id" = t."createdById"
              WHERE ${where.join(" AND ")}
              GROUP BY t."id"
              ORDER BY t."kind", t."name" COLLATE NOCASE, t."ownerId"
              LIMIT :limit OFFSET :offset`
        )
        .all(params)
        .map((row) => parseAliases(row as WithAliasesJson<TagWithCountRow>));

    const total = (
        db
            .prepare(`SELECT count(*) AS n FROM "Tag" t WHERE ${where.join(" AND ")}`)
            .get(params) as {
            n: number;
        }
    ).n;

    return { rows, total };
};

export interface BrowseTagRow extends TagRow {
    /** Listable items carrying it, videos and photos counted apart. */
    videoCount: number;
    imageCount: number;
    /** The viewer's own clips, tagged themselves or cut from a video that is (`taggedClipsSql`). */
    clipCount: number;
    aliases: string[];
    /** The viewer's own mark (§6 "Favourite tags"), 1 or null like every flag. */
    favorite: 1 | null;
    /** The viewer's average rating of its videos, or null with too few rated to say. */
    averageRating: number | null;
    lastTaggedAt: string | null;
    createdAt: string;
    /** With one keyword asked for: whether it is on this tag, and on how many of its items. */
    pickedOnThem: 0 | 1 | null;
    pickedItems: number | null;
}

export interface BrowseOptions {
    kind: string;
    /** Matched against the name or an alias, by `tagSearchCondition`. */
    search?: string;
    sort: TagBrowseSort;
    /** The sort's own when left out. */
    direction?: SortDirection;
    /** The permutation the random sort runs in. */
    shuffle: ShuffleParams;
    /** Whose favourites to mark, and with `favorite`, to keep; and whose grid the counts match. */
    viewerId: string;
    /** The viewer's libraries, so a count matches the grid it opens. */
    rootIds: string[];
    /** Only the library's, or only the viewer's own (§6). */
    scope?: TagScope;
    /** The viewer's favourites, or everything but them. */
    favorite?: MarkFilter;
    /** Those they honored, or everything but them (§6 "Honors"). */
    honored?: MarkFilter;
    /** Only tags whose picture somebody chose from a video or a photo, the app chose, or none. */
    picture?: TagBrowsePicture;
    /** By how sharp the picture shown is: any of those named. */
    sharpness?: TagBrowseSharpness[];
    /** Whether it is on any photos, or clips of the viewer's. */
    photos?: TagBrowseYesNo;
    clips?: TagBrowseYesNo;
    /** The tags nothing carries, instead of those something does. */
    unused?: boolean;
    /** Only performers in a pair waiting on Same person? (§5f). */
    duplicates?: boolean;
    /** Whether they have a name (§6 "Mystery performers"). */
    named?: TagBrowseYesNo;
    /** Whether it has any links (§6 "A tag's links"). */
    links?: TagBrowseYesNo;
    /** By how many videos carry it, and by the viewer's average rating: any of those named. */
    size?: TagBrowseSize[];
    rating?: TagBrowseRating[];
    /** Performers or sources by their keywords (§6): having any or all, and having none. */
    keywords?: string[];
    keywordMatch?: "any" | "all";
    notKeywords?: string[];
    /** Where those are looked for (anywhere), and on how many of their items (any). */
    keywordsOn?: TagKeywordsOn;
    keywordAmount?: TagKeywordAmount;
    limit: number;
    offset: number;
}

/**
 * The picture on tag `t` is one somebody chose, as this viewer sees it: a chosen picture whose item
 * they cannot see gives way to the automatic one (`tagPictureRepo.effectiveFor`), so it does not
 * count as chosen here either. The item says what it was taken from; once purged, the moment does,
 * which only a video has.
 */
const chosenPicture = (from?: "video" | "image"): string =>
    `EXISTS (SELECT 1 FROM "TagPicture" tp LEFT JOIN "Media" pm ON pm."id" = tp."mediaId"
              WHERE tp."tagId" = t."id" AND tp."source" = 'user'
                AND (tp."mediaId" IS NULL OR (pm."listable" = 1
                     AND pm."listRootId" IN (SELECT value FROM json_each(:rootIds))))
                ${
                    from
                        ? `AND coalesce(pm."kind", iif(tp."atMs" IS NULL, 'image', 'video')) = '${from}'`
                        : ""
                })`;

/**
 * The picture tag `t` shows this viewer has one of its own, chosen or automatic: one taken from
 * an item they can see, or from one since purged (`tagPictureRepo.effectiveFor`).
 */
const visiblePicture = (tag: string): string =>
    `EXISTS (SELECT 1 FROM "TagPicture" tp LEFT JOIN "Media" pm ON pm."id" = tp."mediaId"
              WHERE tp."tagId" = ${tag}."id"
                AND (tp."mediaId" IS NULL OR (pm."listable" = 1
                     AND pm."listRootId" IN (SELECT value FROM json_each(:rootIds)))))`;

/**
 * Keyword `t` is pictured by who it is on (§6 "A keyword's picture from who it is on"): nobody
 * chose one for it, and it is on enough performers, or sources, that have one. The rule the
 * tag picture service applies to `tagPictureRepo.carrierPictures`.
 */
const SHOWS_PANELS = `(t."kind" = 'tag' AND NOT ${chosenPicture()} AND EXISTS (
             SELECT 1 FROM "TagKeyword" ck
               JOIN "Tag" carrier ON carrier."id" = ck."tagId" AND carrier."ownerId" IS NULL
              WHERE ck."keywordId" = t."id" AND ${visiblePicture("carrier")}
              GROUP BY carrier."kind"
             HAVING count(*) >= iif(EXISTS (
                        SELECT 1 FROM "MediaTag" cmt JOIN "Media" cm ON cm."id" = cmt."mediaId"
                         WHERE cmt."tagId" = t."id" AND cm."listable" = 1
                           AND cm."listRootId" IN (SELECT value FROM json_each(:rootIds))
                    ), ${TAG_PANELS_OVER_ITEMS}, 1)))`;

/**
 * The source pixels across of the picture tag `t` shows this viewer: the chosen one's where they
 * can see it, else the automatic one's (§6 "How sharp a picture is"). NULL for a stand-in, and for
 * a keyword pictured by who it is on, whose panels are other tags' pictures.
 */
const PICTURE_PX = `(SELECT tp."sourcePx" FROM "TagPicture" tp
                       LEFT JOIN "Media" pm ON pm."id" = tp."mediaId"
                      WHERE tp."tagId" = t."id"
                        AND (tp."mediaId" IS NULL OR (pm."listable" = 1
                             AND pm."listRootId" IN (SELECT value FROM json_each(:rootIds))))
                        AND NOT ${SHOWS_PANELS}
                      ORDER BY tp."source" = 'auto' LIMIT 1)`;

/** The figures a row shows, as SQL: the filters, the order and the row all read these. */
const VIDEOS = `coalesce(media."v", 0)`;
const PHOTOS = `coalesce(media."i", 0)`;
const CLIPS = `coalesce(clips."c", 0)`;
/** NULL until enough of its videos are rated to have an average (`TAG_RATING_MINIMUM`). */
const AVERAGE = `iif(media."rated" >= ${TAG_RATING_MINIMUM}, media."stars" * 1.0 / media."rated", NULL)`;

/** Tag `t` has a web address of its own (§6 "A tag's links"). */
const HAS_LINKS = `EXISTS (SELECT 1 FROM "TagLink" tl WHERE tl."tagId" = t."id")`;

/**
 * The filter panel's questions, and each answer as a condition. One table for the filter and for
 * the count beside each answer, and on the figures the row itself shows, so none of them can
 * disagree.
 */
const BROWSE_CONDITIONS = {
    /** The library's, or the viewer's own: a list holds nobody else's (`inVocabulary`). */
    scope: { public: `t."ownerId" IS NULL`, private: `t."ownerId" IS NOT NULL` } satisfies Record<
        TagScope,
        string
    >,
    favorite: { yes: `ut."favorite" IS NOT NULL`, no: `ut."favorite" IS NULL` },
    honored: { yes: `ut."honored" IS NOT NULL`, no: `ut."honored" IS NULL` },
    photos: { yes: `${PHOTOS} > 0`, no: `${PHOTOS} = 0` },
    clips: { yes: `${CLIPS} > 0`, no: `${CLIPS} = 0` },
    // Always asked, one way or the other: a list is of what is used unless it is of what is not.
    unused: { yes: `unused."id" IS NOT NULL`, no: `unused."id" IS NULL` },
    duplicates: {
        yes: `t."id" IN (SELECT iif(side."n" = 1, p."tagId", p."otherTagId")
                           FROM "SamePersonPair" p, (SELECT 1 AS "n" UNION ALL SELECT 2) side
                          WHERE NOT EXISTS (
                                SELECT 1 FROM "SamePersonDecision" d
                                 WHERE d."tagIdLow" = min(p."tagId", p."otherTagId")
                                   AND d."tagIdHigh" = max(p."tagId", p."otherTagId")))`,
    },
    named: { yes: `t."unnamed" IS NULL`, no: `t."unnamed" IS NOT NULL` },
    links: { yes: HAS_LINKS, no: `NOT ${HAS_LINKS}` },
    size: {
        none: `${VIDEOS} = 0`,
        one: `${VIDEOS} = 1`,
        few: `${VIDEOS} BETWEEN 2 AND 9`,
        some: `${VIDEOS} BETWEEN 10 AND 49`,
        many: `${VIDEOS} >= 50`,
    } satisfies Record<TagBrowseSize, string>,
    // `ifnull`, so a tag with no average fails a bound rather than making it NULL.
    rating: {
        high: `ifnull(${AVERAGE} >= 4, 0)`,
        middle: `ifnull(${AVERAGE} >= 3 AND ${AVERAGE} < 4, 0)`,
        low: `ifnull(${AVERAGE} < 3, 0)`,
        none: `(${AVERAGE}) IS NULL`,
    } satisfies Record<TagBrowseRating, string>,
    picture: {
        video: chosenPicture("video"),
        photo: chosenPicture("image"),
        auto: `NOT ${chosenPicture()} AND (${visiblePicture("t")} OR ${SHOWS_PANELS})`,
        none: `NOT ${visiblePicture("t")} AND NOT ${SHOWS_PANELS}`,
    } satisfies Record<TagBrowsePicture, string>,
    // `ifnull`, so a stand-in -- no pixels to count -- fails every band.
    sharpness: {
        sharp: `ifnull(${PICTURE_PX} >= ${SHARP_PICTURE_PX}, 0)`,
        soft: `ifnull(${PICTURE_PX} >= ${SOFT_PICTURE_PX} AND ${PICTURE_PX} < ${SHARP_PICTURE_PX}, 0)`,
        grainy: `ifnull(${PICTURE_PX} < ${SOFT_PICTURE_PX}, 0)`,
    } satisfies Record<TagBrowseSharpness, string>,
};

type BrowseQuestion = keyof typeof BROWSE_CONDITIONS;

/** The conditions a browse asks for, one per question answered; several answers are any of them. */
const browseConditions = (options: BrowseOptions): Map<BrowseQuestion, string> => {
    const asked = new Map<BrowseQuestion, string>();
    const answers: Record<BrowseQuestion, readonly string[]> = {
        scope: options.scope ? [options.scope] : [],
        favorite: options.favorite ? [options.favorite] : [],
        honored: options.honored ? [options.honored] : [],
        photos: options.photos ? [options.photos] : [],
        clips: options.clips ? [options.clips] : [],
        // A duplicate is often the one nothing carries, so those asked for hold both kinds.
        unused: options.unused ? ["yes"] : options.duplicates ? [] : ["no"],
        duplicates: options.duplicates ? ["yes"] : [],
        named: options.named ? [options.named] : [],
        links: options.links ? [options.links] : [],
        size: options.size ?? [],
        rating: options.rating ?? [],
        picture: options.picture ? [options.picture] : [],
        sharpness: options.sharpness ?? [],
    };

    for (const question of Object.keys(answers) as BrowseQuestion[]) {
        const conditions: Record<string, string> = BROWSE_CONDITIONS[question];
        const chosen = answers[question].map((answer) => `(${conditions[answer]})`);

        if (chosen.length > 0) asked.set(question, `(${chosen.join(" OR ")})`);
    }

    return asked;
};

/**
 * Every kind an item can be -- always true, and stated so the tag counts stay index-only.
 *
 * A count split by kind reads `m."kind"`, and a count narrowed to the viewer reads
 * `m."listRootId"`; without an index holding both, each assignment fetched its item's whole
 * row: ~1,000 pages for a page of the Tags page on a production-sized library (§20).
 * `idx_Media_listable_id_kind_root` holds them, and this term is that index's own WHERE: a
 * partial index is usable only by a query that states it, which is what keeps the library's
 * queries off it (see its migration). Built from `mediaKinds` -- the list the CHECK constraint
 * enforces -- so it matches the index's literal list; tagRepo.test.ts asserts the plans.
 *
 * Only in `VISIBLE_TO_VIEWER`. A join that only tests `listable` stays on the one-column
 * index: the term there buys nothing, and in some shapes it tempts the planner to start from
 * `Media` by kind instead, which reads the library.
 */
const ANY_KIND = `m."kind" IN (${mediaKinds.map((kind) => `'${kind}'`).join(", ")})`;

/** Who is asking, for the counts and samples that must match what their grid would show. */
export interface TagViewer {
    userId: string;
    /** `AuthContext.accessibleRootIds`: the libraries this viewer can reach. */
    rootIds: string[];
}

/**
 * The grid's population, as a condition on `m`: listable, in a library the viewer can reach,
 * and not hidden by them -- what `mediaRepo.listByIds` and the library query both apply.
 *
 * On every tag count that leads to a grid, so a number cannot say twelve and open nine.
 * Bound as `:viewer` and `:rootIds`; see `viewerParams`.
 *
 * Joined to `MEDIA_VISIBLE`, neither check reads the item's row: the root and the kind are in
 * its index, and the hidden check probes `idx_UserMedia_hidden`, which holds only hidden rows
 * -- named, because the planner otherwise takes the primary key and reads a page of
 * somebody's ratings and positions per item.
 */
export const VISIBLE_TO_VIEWER = `m."listable" = 1 AND ${ANY_KIND}
    AND m."listRootId" IN (SELECT value FROM json_each(:rootIds))
    AND NOT EXISTS (SELECT 1 FROM "UserMedia" um INDEXED BY "idx_UserMedia_hidden"
                     WHERE um."userId" = :viewer AND um."mediaId" = m."id"
                       AND um."hidden" IS NOT NULL)`;

/**
 * `Media` as every viewer-narrowed tag count joins it: through the one index that answers
 * `VISIBLE_TO_VIEWER` and the kind split without the row.
 *
 * Named rather than left to the planner, which otherwise prefers the unique
 * `idx_Media_listable_id` and reads each row for its root. The "Appears with" statements also
 * reach it by `CROSS JOIN`, which SQLite never reorders: left alone, the planner read every
 * other tag on an item before checking the item could be seen at all. `tagRepo.test.ts`
 * asserts the plans.
 */
export const MEDIA_VISIBLE = `"Media" m INDEXED BY "idx_Media_listable_id_kind_root"`;

/**
 * The viewer's own clips and the tags each is counted under: "tagId", "clipId", "taggedAt" (§14e
 * "Tag pages count your clips"). A tag on the clip itself or on its video, as the Clips tab finds
 * them with "Tags may be on the clip's video" on, which is how every link from these counts opens
 * it. A clip with a tag both ways is here twice, so count distinct clips.
 *
 * Always from the clips' end: a person has hundreds, where one tag may be on thousands of videos.
 * The video's tags are asked for as two legs because each owner's assignments have a partial index
 * of their own, and an OR of the two can use neither. Binds `viewerParams`.
 */
const taggedClipsSql = (
    /** Narrows the assignments, as a condition on `ct`. */
    tags = "1"
): string => {
    const leg = (assignments: string, taggedAt: string): string =>
        `SELECT ct."tagId", c."id" AS "clipId", ${taggedAt} AS "taggedAt"
           FROM "Clip" c
          CROSS JOIN ${MEDIA_VISIBLE} ON m."id" = c."mediaId" AND ${VISIBLE_TO_VIEWER}
          CROSS JOIN ${assignments}
          WHERE c."userId" = :viewer AND ${tags}`;

    return [
        leg(`"ClipTag" ct ON ct."clipId" = c."id"`, `ct."createdAt"`),
        // The video's own count already says when it was tagged.
        leg(`"MediaTag" ct ON ct."mediaId" = c."mediaId" AND ct."userId" IS NULL`, "NULL"),
        leg(`"MediaTag" ct ON ct."mediaId" = c."mediaId" AND ct."userId" = :viewer`, "NULL"),
    ].join(" UNION ALL ");
};

export const viewerParams = (viewer: TagViewer): { viewer: string; rootIds: string } => ({
    viewer: viewer.userId,
    rootIds: JSON.stringify(viewer.rootIds),
});

/**
 * The performers and sources found with some keywords, and on how many items: "tagId",
 * "keywordId", "kind", "n" (§6 "Keywords, on them and on their videos").
 *
 * Always from the keyword's end, as the library asks it (§20 "Keywords on performers, asked of
 * items"): the cost is the keywords' own assignments, never a performer's thousand videos. The
 * grid's population, and only the viewer's own private assignments. Binds `viewerParams`.
 */
export const keywordItemsSql = (
    /** The keywords, as a parenthesised list. */
    keywordsSql: string,
    /** Narrows the performers and sources, as a condition on `other`. */
    carriers = "1"
): string =>
    `SELECT other."tagId", mine."tagId" AS "keywordId", ck."kind", count(*) AS "n"
       FROM "MediaTag" mine
      CROSS JOIN ${MEDIA_VISIBLE} ON m."id" = mine."mediaId" AND ${VISIBLE_TO_VIEWER}
      CROSS JOIN "MediaTag" other ON other."mediaId" = mine."mediaId" AND other."userId" IS NULL
                            AND ${carriers}
       JOIN "Tag" ck ON ck."id" = other."tagId" AND ck."kind" IN ('performer', 'source')
      WHERE mine."tagId" IN ${keywordsSql}
        AND (mine."userId" IS NULL OR mine."userId" = :viewer)
      GROUP BY other."tagId", mine."tagId"`;

/** The performers and sources some keywords are on themselves: "tagId", "keywordId", "kind". */
export const keywordCarriersSql = (keywordsSql: string): string =>
    `SELECT tk."tagId", tk."keywordId", ct."kind"
       FROM "TagKeyword" tk
       JOIN "Tag" kw ON kw."id" = tk."keywordId"
            AND (kw."ownerId" IS NULL OR kw."ownerId" = :viewer)
       JOIN "Tag" ct ON ct."id" = tk."tagId"
      WHERE tk."keywordId" IN ${keywordsSql}`;

/** How many performers and sources have each keyword, on them or on their items. */
export const keywordReachSql = (keywordsSql: string): string =>
    `SELECT "keywordId", sum("kind" = 'performer') AS "performer", sum("kind" = 'source') AS "source"
       FROM (${keywordCarriersSql(keywordsSql)}
             UNION
             SELECT "tagId", "keywordId", "kind" FROM (${keywordItemsSql(keywordsSql)}))
      GROUP BY "keywordId"`;

/** How many of a performer's items a keyword must be on (`tagKeywordAmountSchema`). */
const KEYWORD_AMOUNT: Record<TagKeywordAmount, string> = {
    any: "1",
    several: `ki."n" >= ${KEYWORD_SEVERAL}`,
    half: `ki."n" * 2 >= ic."v" + ic."i"`,
};

const BROWSE_ORDER: Record<TagBrowseSort, (direction: "ASC" | "DESC") => string> = {
    // Videos are what somebody browses a facet for; photos only break a tie.
    // Clips after both: a tag only your clips carry sorts below every tag with an item.
    count: (dir) => `"videoCount" ${dir}, "imageCount" ${dir}, "clipCount" ${dir}`,
    photos: (dir) => `"imageCount" ${dir}, "videoCount" ${dir}`,
    name: (dir) => `t."name" COLLATE NOCASE ${dir}`,
    recent: (dir) => `"lastTaggedAt" ${dir}`,
    created: (dir) => `t."createdAt" ${dir}`,
    // Unrated last both ways: having no average is not a low one.
    rating: (dir) => `"averageRating" ${dir} NULLS LAST, "videoCount" DESC`,
    clips: (dir) => `"clipCount" ${dir}, "videoCount" ${dir}`,
    // Few marks and many tags, so within each group the order is the list's usual one, both ways.
    favorite: (dir) =>
        `ifnull(ut."honored", 0) ${dir}, ifnull(ut."favorite", 0) ${dir},
         "videoCount" DESC, "imageCount" DESC, "clipCount" DESC`,
    keywordItems: (dir) => `"pickedItems" ${dir}, "pickedOnThem" DESC, "videoCount" DESC`,
    // Those with enough in common first, both ways: one of one is all of theirs, and says little.
    keywordShare: (dir) =>
        `ifnull("pickedItems", 0) >= ${KEYWORD_SEVERAL} DESC,
         "pickedItems" * 1.0 / max(1, ${VIDEOS} + ${PHOTOS}) ${dir}, "pickedItems" DESC`,
    reach: (dir) =>
        `ifnull((SELECT "performer" FROM "keywordReach" WHERE "keywordId" = t."id"), 0) ${dir},
         ifnull((SELECT "source" FROM "keywordReach" WHERE "keywordId" = t."id"), 0) ${dir}`,
    random: () => `(t.rowid * :a + :b) % :prime`,
};

/**
 * On no item, but listed all the same (§6 "Keywords on performers and sources"): a keyword that
 * is only on performers or sources, and a performer or source that carries one -- somebody to
 * find more of, whom the library may have nothing of yet.
 */
const DESCRIPTIVE = `EXISTS (SELECT 1 FROM "TagKeyword" tk WHERE tk."keywordId" = t."id")
                OR EXISTS (SELECT 1 FROM "TagKeyword" tk
                             JOIN "Tag" kw ON kw."id" = tk."keywordId"
                              AND (kw."ownerId" IS NULL OR kw."ownerId" = :viewer)
                            WHERE tk."tagId" = t."id")`;

/**
 * On nothing at all, whoever is asking (§6 "Tidying the vocabulary"): no item in the library, no
 * clip of anybody's (§14d), and neither describing anybody nor described. Never the viewer's own
 * reach: these are offered for deletion, and a tag on a library they cannot open is in use.
 */
const NOTHING_CARRIES = (tag: string): string =>
    `NOT EXISTS (SELECT 1 FROM "MediaTag" amt
                    JOIN "Media" am ON am."id" = amt."mediaId" AND am."listable" = 1
                   WHERE amt."tagId" = ${tag}."id")
     AND NOT EXISTS (SELECT 1 FROM "ClipTag" act WHERE act."tagId" = ${tag}."id")
     AND NOT EXISTS (SELECT 1 FROM "TagKeyword" atk WHERE atk."keywordId" = ${tag}."id")
     AND NOT EXISTS (SELECT 1 FROM "TagKeyword" atk WHERE atk."tagId" = ${tag}."id")`;

/**
 * The statement every browse read is built from: the facet's counts, joined to its tags, and the
 * filters asked as conditions. The page and the panel's counts share it, so a row and the number
 * beside an answer are the same figures.
 */
const browseStatement = (domain: DomainKind, owner: TagVocabulary, options: BrowseOptions) => {
    const asked = browseConditions(options);
    let searched = "1";
    const params: Record<string, unknown> = {
        domain,
        owner: vocabularyOwner(owner),
        kind: options.kind,
        ...viewerParams({ userId: options.viewerId, rootIds: options.rootIds }),
    };

    if (options.search) {
        const condition = tagSearchCondition(options.search, {
            domain,
            owner,
            kind: options.kind,
        });

        if (condition) {
            searched = condition.sql;
            Object.assign(params, condition.params);
        }
    }

    // Apart from the panel's questions, as the search is: every count beside an answer is of what
    // the keywords leave.
    const keywords = [...new Set(options.keywords ?? [])];
    const notKeywords = [...new Set(options.notKeywords ?? [])];

    const asksKeywords = keywords.length + notKeywords.length > 0;
    const askedKeywords = `(SELECT value FROM json_each(:askedKeywordIds))`;
    const reach = options.keywordsOn ?? "anywhere";
    // Gathered once: the conditions below are repeated in every count of the panel's.
    const onThem = `SELECT "tagId", "keywordId" FROM (${keywordCarriersSql(askedKeywords)})`;
    const onItems = `SELECT ki."tagId", ki."keywordId" FROM "keywordItems" ki
                       JOIN "itemCounts" ic ON ic."id" = ki."tagId"
                      WHERE ${KEYWORD_AMOUNT[options.keywordAmount ?? "any"]}`;
    const keywordTables = asksKeywords
        ? `, "keywordItems" AS MATERIALIZED (${keywordItemsSql(askedKeywords)}
            ), "keywordHits" AS MATERIALIZED (${
                reach === "them"
                    ? onThem
                    : reach === "videos"
                      ? onItems
                      : `${onThem} UNION ${onItems}`
            })`
        : "";

    if (asksKeywords) params.askedKeywordIds = JSON.stringify([...keywords, ...notKeywords]);

    if (keywords.length > 0) {
        const all = options.keywordMatch === "all";

        searched += ` AND t."id" IN (SELECT "tagId" FROM "keywordHits"
             WHERE "keywordId" IN (SELECT value FROM json_each(:keywordIds))
             GROUP BY "tagId"${all ? ` HAVING count(*) = :keywordCount` : ""})`;
        params.keywordIds = JSON.stringify(keywords);
        if (all) params.keywordCount = keywords.length;
    }

    if (notKeywords.length > 0) {
        searched += ` AND t."id" NOT IN (SELECT "tagId" FROM "keywordHits"
             WHERE "keywordId" IN (SELECT value FROM json_each(:notKeywordIds)))`;
        params.notKeywordIds = JSON.stringify(notKeywords);
    }

    // What a row says of the one keyword asked for: on them, and on how many of their items.
    const picked = keywords.length === 1;
    const pickedColumns = picked
        ? `ifnull((SELECT "n" FROM "keywordItems"
                    WHERE "tagId" = t."id" AND "keywordId" = :pickedKeyword), 0) AS "pickedItems",
           EXISTS (SELECT 1 FROM (${keywordCarriersSql("(:pickedKeyword)")}) own
                    WHERE own."tagId" = t."id") AS "pickedOnThem"`
        : `NULL AS "pickedItems", NULL AS "pickedOnThem"`;

    if (picked) params.pickedKeyword = keywords[0];

    /**
     * Counted apart, then joined to the tag: what the viewer can see of the library, and their
     * own clips (§14e "What a kind is", 2026-11-08). A tag only clips carry used to be on no list
     * at all, and its page said nothing carried it.
     *
     * The items' count is narrowed to this facet and system first, so it never reads the
     * assignments of tags the page cannot show. The clips' starts from the clips, which are few.
     *
     * The viewer's ratings are read once, whole, off `idx_UserMedia_rating` and joined in memory.
     * Looked up an item at a time they would cost a page of `UserMedia` per assignment.
     */
    const counted = `WITH "ratings" AS MATERIALIZED (
                SELECT "mediaId", "rating"
                  FROM "UserMedia" INDEXED BY "idx_UserMedia_rating"
                 WHERE "userId" = :viewer AND "rating" IS NOT NULL
            ), "itemCounts" AS MATERIALIZED (
                SELECT mt."tagId" AS "id",
                       sum(m."kind" = 'video') AS "v", sum(m."kind" = 'image') AS "i",
                       sum(iif(m."kind" = 'video', r."rating", NULL)) AS "stars",
                       count(iif(m."kind" = 'video', r."rating", NULL)) AS "rated",
                       max(mt."createdAt") AS "recent"
                  FROM "Tag" ct0
                  JOIN "MediaTag" mt ON mt."tagId" = ct0."id"
                       AND ${inVocabulary('mt."userId"', owner)}
                  JOIN ${MEDIA_VISIBLE} ON m."id" = mt."mediaId" AND ${VISIBLE_TO_VIEWER}
                  LEFT JOIN "ratings" r ON r."mediaId" = m."id"
                 WHERE ct0."domain" = :domain AND ${inVocabulary('ct0."ownerId"', owner)}
                   AND ct0."kind" = :kind
                 GROUP BY mt."tagId"
            ), "clipCounts" AS (
                SELECT "tagId" AS "id", count(DISTINCT "clipId") AS "c",
                       max("taggedAt") AS "recent"
                  FROM (${taggedClipsSql()})
                 GROUP BY "tagId"
            ), "unused" AS MATERIALIZED (
                SELECT ct2."id" FROM "Tag" ct2
                 WHERE ct2."domain" = :domain AND ${inVocabulary('ct2."ownerId"', owner)}
                   AND ct2."kind" = :kind
                   AND ct2."id" NOT IN (SELECT "id" FROM "itemCounts")
                   AND ${NOTHING_CARRIES("ct2")}
            )${keywordTables}`;
    const from = `FROM "Tag" t
               LEFT JOIN "itemCounts" media ON media."id" = t."id"
               LEFT JOIN "clipCounts" clips ON clips."id" = t."id"
               LEFT JOIN "unused" ON unused."id" = t."id"
               LEFT JOIN "UserTag" ut ON ut."tagId" = t."id" AND ut."userId" = :viewer
              WHERE t."domain" = :domain AND ${inVocabulary('t."ownerId"', owner)}
                AND t."kind" = :kind
                AND (media."id" IS NOT NULL OR clips."id" IS NOT NULL
                     OR unused."id" IS NOT NULL OR ${DESCRIPTIVE})`;

    /** Everything asked, except by one question: what the count beside its answers is of. */
    const matching = (except?: BrowseQuestion): string =>
        [
            searched,
            ...[...asked]
                .filter(
                    ([question]) =>
                        question !== except &&
                        // What pressing it would leave: it asks for the unused as well.
                        !(except === "duplicates" && question === "unused" && !options.unused)
                )
                .map(([, sql]) => sql),
        ].join(" AND ");

    // Every count in one pass over the facet, beside the total that pass was always for.
    const answers = (Object.keys(BROWSE_CONDITIONS) as BrowseQuestion[]).flatMap((question) =>
        Object.entries(BROWSE_CONDITIONS[question]).map(
            ([answer, sql]) =>
                `count(*) FILTER (WHERE ${matching(question)} AND (${sql}))
                    AS "${question}:${answer}"`
        )
    );
    const tally = (): { total: number; unfiltered: number; counts: Record<string, number> } => {
        const { total, unfiltered, ...counts } = db
            .prepare(
                `${counted}
                 SELECT count(*) FILTER (WHERE ${asked.get("unused") ?? "1"}) AS "unfiltered", count(*) FILTER (WHERE ${matching()}) AS "total",
                        ${answers.join(", ")}
                   ${from}`
            )
            .get(params) as Record<string, number>;

        return { total: total ?? 0, unfiltered: unfiltered ?? 0, counts };
    };

    return { counted, from, matching, params, pickedColumns, tally };
};

/**
 * One facet of a vocabulary, as somebody *looking* at it rather than tidying it (§6 "Tags").
 *
 * A tag nothing carries has nothing to show, so it is listed only when `unused` asks for those
 * and nothing else. The count is split by kind, because "Dad's videos" and "Dad's photos" are
 * two different things somebody opens this page for.
 */
export const browseTags = (
    domain: DomainKind,
    owner: TagVocabulary,
    options: BrowseOptions
): {
    rows: BrowseTagRow[];
    total: number;
    unfiltered: number;
    counts: Record<string, number>;
} => {
    if (options.rootIds.length === 0) {
        return { rows: [], total: 0, unfiltered: 0, counts: {} };
    }

    const { counted, from, matching, params, pickedColumns, tally } = browseStatement(
        domain,
        owner,
        options
    );
    const direction =
        (options.direction ?? tagBrowseNaturalDirection(options.sort)) === "asc" ? "ASC" : "DESC";

    const rows = db
        .prepare(
            `${counted}${
                options.sort === "reach"
                    ? `, "keywordReach" AS MATERIALIZED (${keywordReachSql(
                          `(SELECT "id" FROM "Tag"
                             WHERE "domain" = :domain AND ${inVocabulary('"ownerId"', owner)}
                               AND "kind" = :kind)`
                      )})`
                    : ""
            }
             SELECT t."id", t."kind", t."name", t."nameNorm", t."colorKey", t."description",
                    t."ownerId", t."createdById", t."domain", t."unnamed", ut."favorite",
                    ${pickedColumns},
                    ${VIDEOS} AS "videoCount",
                    ${PHOTOS} AS "imageCount",
                    ${CLIPS} AS "clipCount",
                    ${AVERAGE} AS "averageRating",
                    nullif(max(coalesce(media."recent", ''), coalesce(clips."recent", '')), '')
                        AS "lastTaggedAt",
                    t."createdAt",
                    ${ALIASES_COLUMN}
               ${from} AND ${matching()}
              ORDER BY ${BROWSE_ORDER[options.sort](direction)}, t."name" COLLATE NOCASE, t."id"
              LIMIT :limit OFFSET :offset`
        )
        .all({ ...params, ...options.shuffle, limit: options.limit, offset: options.offset })
        .map((row) => parseAliases(row as WithAliasesJson<BrowseTagRow>));

    return { rows, ...tally() };
};

/**
 * A few items per tag, for a page of tags at once, in an order fixed by `seed`.
 *
 * One statement for the page rather than a shuffled library query per tag: thirty rows of
 * filmstrip would otherwise be thirty queries on every scroll. The order is the same computed
 * permutation the shuffled grid sorts by (`rowidShuffleParams`), applied to rowids, so a seed
 * gives the same strip every time it is asked -- which is what lets a strip stay put for a day
 * and be cached rather than reshuffling under somebody who pressed Back.
 *
 * The cost is the page's assignments, not the library. Only listable items, so a thumbnail
 * never leads to something the grid would not show; access and hiding are the caller's, via
 * `mediaRepo.listByIds`, which is why callers ask for a few more than they will draw.
 */
/**
 * A tag's strip is its videos, and its photos only when it has no videos (§14e "Videos unless
 * you ask"). Videos rank first, so the photos a tag with videos still drew are all ranked after
 * them and are dropped by `VIDEO_OR_NONE` -- a short strip of videos rather than one topped up
 * with photos. Both need the window's `kind` and `hasVideo` columns beside them.
 */
const VIDEOS_FIRST = `(m."kind" = 'video') DESC`;
const VIDEO_OR_NONE = `("kind" = 'video' OR "hasVideo" = 0)`;

export const sampleMediaIdsByTag = (
    tagIds: string[],
    owner: TagVocabulary,
    shuffle: { a: number; b: number; prime: number },
    perTag: number
): Map<string, string[]> => {
    const byTag = new Map<string, string[]>();

    if (tagIds.length === 0) {
        return byTag;
    }

    const rows = db
        .prepare(
            `SELECT "tagId", "mediaId" FROM (
                 SELECT mt."tagId", mt."mediaId", m."kind",
                        row_number() OVER (
                            PARTITION BY mt."tagId"
                            ORDER BY ${VIDEOS_FIRST}, (m.rowid * :a + :b) % :prime
                        ) AS "rank",
                        max(m."kind" = 'video') OVER (PARTITION BY mt."tagId") AS "hasVideo"
                   FROM "MediaTag" mt
                   JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1
                  WHERE mt."tagId" IN (SELECT value FROM json_each(:tagIds))
                    AND ${inVocabulary('mt."userId"', owner)}
             )
             WHERE "rank" <= :perTag AND ${VIDEO_OR_NONE}
             ORDER BY "tagId", "rank"`
        )
        .all({
            tagIds: JSON.stringify(tagIds),
            owner: vocabularyOwner(owner),
            a: shuffle.a,
            b: shuffle.b,
            prime: shuffle.prime,
            perTag,
        }) as { tagId: string; mediaId: string }[];

    for (const row of rows) {
        const existing = byTag.get(row.tagId);

        if (existing) existing.push(row.mediaId);
        else byTag.set(row.tagId, [row.mediaId]);
    }

    return byTag;
};

/**
 * One tag's photographs, in the seed's order: the photos shelf on the page of a tag that has
 * videos, whose strip (`sampleMediaIdsByTag`) keeps to those. The same permutation the shuffled
 * grid sorts by, so the shelf is the first page of the photos' shuffled grid, and the same cost:
 * this tag's assignments, not the library. Access and hiding are the caller's.
 */
export const samplePhotoIdsOfTag = (
    tagId: string,
    owner: TagOwner,
    shuffle: { a: number; b: number; prime: number },
    limit: number
): string[] =>
    (
        db
            .prepare(
                `SELECT mt."mediaId" FROM "MediaTag" mt
                   JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1
                  WHERE mt."tagId" = :tagId AND mt."userId" IS :owner AND m."kind" = 'image'
                  ORDER BY (m.rowid * :a + :b) % :prime
                  LIMIT :limit`
            )
            .all({ tagId, owner, a: shuffle.a, b: shuffle.b, prime: shuffle.prime, limit }) as {
            mediaId: string;
        }[]
    ).map((row) => row.mediaId);

/** Items carrying one tag that the viewer's grid would show, videos and photos apart. */
export const countByKind = (
    tagId: string,
    viewer: TagViewer
): { videoCount: number; imageCount: number; clipCount: number } => {
    if (viewer.rootIds.length === 0) {
        return { videoCount: 0, imageCount: 0, clipCount: 0 };
    }

    return db
        .prepare(
            `SELECT COALESCE(sum(m."kind" = 'video'), 0) AS "videoCount",
                    COALESCE(sum(m."kind" = 'image'), 0) AS "imageCount",
                    -- The viewer's own clips, as the browse rows count them (§14e).
                    (SELECT count(DISTINCT "clipId")
                       FROM (${taggedClipsSql('ct."tagId" = :tagId')})) AS "clipCount"
               FROM "MediaTag" mt
               JOIN ${MEDIA_VISIBLE} ON m."id" = mt."mediaId" AND ${VISIBLE_TO_VIEWER}
              WHERE mt."tagId" = :tagId`
        )
        .get({ tagId, ...viewerParams(viewer) }) as {
        videoCount: number;
        imageCount: number;
        clipCount: number;
    };
};

/** One viewer's ratings of a set of videos, 1★ to 5★, with what the histogram says under it. */
export interface RatingCountsRow {
    rating1: number;
    rating2: number;
    rating3: number;
    rating4: number;
    rating5: number;
    unwatched: number;
    lastViewedAt: string | null;
}

const RATING_COUNTS = `
    coalesce(sum(um."rating" = 1), 0) AS "rating1",
    coalesce(sum(um."rating" = 2), 0) AS "rating2",
    coalesce(sum(um."rating" = 3), 0) AS "rating3",
    coalesce(sum(um."rating" = 4), 0) AS "rating4",
    coalesce(sum(um."rating" = 5), 0) AS "rating5"`;

const NO_RATINGS: RatingCountsRow = {
    rating1: 0,
    rating2: 0,
    rating3: 0,
    rating4: 0,
    rating5: 0,
    unwatched: 0,
    lastViewedAt: null,
};

/**
 * The viewer's ratings of one tag's videos, how many of them they never watched, and when they
 * last saw any (§6 "A tag's ratings"). Videos only, as Insights counts taste (§14i), and the
 * grid's population, so a column opens as many as it shows.
 */
export const ratingCounts = (tagId: string, viewer: TagViewer): RatingCountsRow => {
    if (viewer.rootIds.length === 0) return NO_RATINGS;

    return db
        .prepare(
            `SELECT ${RATING_COUNTS},
                    coalesce(sum(NOT ${WATCHED}), 0) AS "unwatched",
                    max(um."lastViewedAt") AS "lastViewedAt"
               FROM "MediaTag" mt
               JOIN ${MEDIA_VISIBLE} ON m."id" = mt."mediaId" AND ${VISIBLE_TO_VIEWER}
                    AND m."kind" = 'video'
               LEFT JOIN "UserMedia" um ON um."userId" = :viewer AND um."mediaId" = m."id"
              WHERE mt."tagId" = :tagId`
        )
        .get({ tagId, ...viewerParams(viewer) }) as RatingCountsRow;
};

/**
 * The viewer's ratings of every video in the room they can see: the ghost a tag's histogram is
 * drawn against. Walks only their rated rows (`idx_UserMedia_rating`), not the room.
 */
export const roomRatingCounts = (viewer: TagViewer): RatingCountsRow => {
    if (viewer.rootIds.length === 0) return NO_RATINGS;

    const row = db
        .prepare(
            `SELECT ${RATING_COUNTS}
               FROM "UserMedia" um INDEXED BY "idx_UserMedia_rating"
               JOIN ${MEDIA_VISIBLE} ON m."id" = um."mediaId" AND ${VISIBLE_TO_VIEWER}
                    AND m."kind" = 'video'
              WHERE um."userId" = :viewer AND um."rating" IS NOT NULL`
        )
        .get(viewerParams(viewer)) as Omit<RatingCountsRow, "unwatched" | "lastViewedAt">;

    return { ...row, unwatched: 0, lastViewedAt: null };
};

export interface CompanionRow {
    tagId: string;
    name: string;
    /** Its facet: a performer, a source, a keyword. */
    kind: string;
    /** Items carrying both that the viewer's grid would show. */
    shared: number;
    /** Of those, the photos: which tab the grid of both opens on. */
    photos: number;
    /** How many of its facet share anything at all, the same on every row of a facet. */
    found: number;
}

/**
 * What else turns up alongside a tag: the tags sharing items with it, the most shared `perKind`
 * of each facet (§6 "Found with").
 *
 * "Found with" on any tag's page. The library's tags and the viewer's own private keywords, never
 * anybody else's: each is a link to a page this viewer can open. Capped per facet rather
 * than overall, so a performer's few keywords do not crowd out the people they appear with, nor
 * a keyword's people its places.
 *
 * Counted over what this viewer can see, because the count is a promise about the grid its
 * row leads to. Each item is checked before its other tags are read, so one the viewer cannot
 * see costs a probe rather than a walk of its tags; see `MEDIA_VISIBLE` for how. The facet does
 * not change the walk -- every tag on every item is read either way -- so asking for all of
 * them costs what asking for one did.
 */
export const companions = (tagId: string, perKind: number, viewer: TagViewer): CompanionRow[] => {
    if (viewer.rootIds.length === 0) {
        return [];
    }

    return db
        .prepare(
            `SELECT "tagId", "name", "kind", "shared", "photos", "found" FROM (
                 SELECT other."tagId", t."name", t."kind", count(*) AS "shared",
                        sum(m."kind" = 'image') AS "photos",
                        count(*) OVER (PARTITION BY t."kind") AS "found",
                        row_number() OVER (
                            PARTITION BY t."kind"
                            ORDER BY count(*) DESC, t."name" COLLATE NOCASE
                        ) AS "rank"
                   FROM "MediaTag" mine
                  CROSS JOIN ${MEDIA_VISIBLE} ON m."id" = mine."mediaId" AND ${VISIBLE_TO_VIEWER}
                  CROSS JOIN "MediaTag" other ON other."mediaId" = mine."mediaId"
                                        AND other."tagId" <> mine."tagId"
                                        AND (other."userId" IS NULL OR other."userId" = :viewer)
                   JOIN "Tag" t ON t."id" = other."tagId"
                               AND t."domain" = (SELECT "domain" FROM "Tag" WHERE "id" = :tagId)
                  WHERE mine."tagId" = :tagId
                  GROUP BY other."tagId"
             )
             WHERE "rank" <= :perKind
             ORDER BY "shared" DESC, "name" COLLATE NOCASE`
        )
        .all({
            tagId,
            perKind,
            ...viewerParams(viewer),
        }) as CompanionRow[];
};

/**
 * Each tag's own library items that the viewer's grid would show, for a page's "9 of 11"
 * (§6 "Found with"): the denominator of how much of a companion's items one tag is.
 *
 * The grid's population, as `companions` counts the numerator, so the share is of the same
 * things. One statement for every candidate, through `idx_MediaTag_tagId` and the covering
 * `MEDIA_VISIBLE`; it costs the candidates' assignments, which `COMPANION_SHARE_POOL` bounds.
 */
export const visibleItemCounts = (tagIds: string[], viewer: TagViewer): Map<string, number> => {
    if (tagIds.length === 0 || viewer.rootIds.length === 0) {
        return new Map();
    }

    const rows = db
        .prepare(
            `SELECT mt."tagId", count(*) AS "total"
               FROM "MediaTag" mt
              CROSS JOIN ${MEDIA_VISIBLE} ON m."id" = mt."mediaId" AND ${VISIBLE_TO_VIEWER}
              WHERE mt."tagId" IN (SELECT value FROM json_each(:tagIds))
                AND mt."userId" IS NULL
              GROUP BY mt."tagId"`
        )
        .all({ tagIds: JSON.stringify(tagIds), ...viewerParams(viewer) }) as {
        tagId: string;
        total: number;
    }[];

    return new Map(rows.map((row) => [row.tagId, row.total]));
};

/**
 * A few items carrying both `tagId` and each companion, in an order fixed by `seed`.
 *
 * `sampleMediaIdsByTag` for pairs: one statement for every companion on the page and the same
 * rowid permutation, over the population `companions` counted -- so a strip is drawn from the
 * items its count promises, rather than oversampled in the hope of enough. It walks the same
 * rows `companions` just counted -- this tag's items and the tags on them -- so it
 * costs what that did, not the library.
 */
export const sampleSharedMediaIds = (
    tagId: string,
    companionIds: string[],
    shuffle: { a: number; b: number; prime: number },
    perCompanion: number,
    viewer: TagViewer
): Map<string, string[]> => {
    const byCompanion = new Map<string, string[]>();

    if (companionIds.length === 0 || viewer.rootIds.length === 0) {
        return byCompanion;
    }

    const rows = db
        .prepare(
            `SELECT "tagId", "mediaId" FROM (
                 SELECT other."tagId", mine."mediaId", m."kind",
                        row_number() OVER (
                            PARTITION BY other."tagId"
                            ORDER BY ${VIDEOS_FIRST}, (m.rowid * :a + :b) % :prime
                        ) AS "rank",
                        max(m."kind" = 'video') OVER (PARTITION BY other."tagId") AS "hasVideo"
                   FROM "MediaTag" mine
                  CROSS JOIN ${MEDIA_VISIBLE} ON m."id" = mine."mediaId" AND ${VISIBLE_TO_VIEWER}
                  CROSS JOIN "MediaTag" other ON other."mediaId" = mine."mediaId"
                                        AND (other."userId" IS NULL OR other."userId" = :viewer)
                                        AND other."tagId" IN (SELECT value FROM json_each(:companionIds))
                  WHERE mine."tagId" = :tagId
             )
             WHERE "rank" <= :perCompanion AND ${VIDEO_OR_NONE}
             ORDER BY "tagId", "rank"`
        )
        .all({
            tagId,
            companionIds: JSON.stringify(companionIds),
            a: shuffle.a,
            b: shuffle.b,
            prime: shuffle.prime,
            perCompanion,
            ...viewerParams(viewer),
        }) as { tagId: string; mediaId: string }[];

    for (const row of rows) {
        const existing = byCompanion.get(row.tagId);

        if (existing) existing.push(row.mediaId);
        else byCompanion.set(row.tagId, [row.mediaId]);
    }

    return byCompanion;
};

/**
 * Moves a tag between the two systems, assignments and all (§6).
 *
 * `assertScopeMatches` treats scope as identity — `Tag.ownerId` and `MediaTag.userId` agree
 * exactly — so a scope change is never one row. Both sides move together in one transaction or
 * the invariant is briefly false, and briefly false is long enough for a concurrent read to
 * see a private tag on a public assignment.
 *
 * Returns the items whose assignments moved, because the caller has to reindex them: public
 * tags are in the search document and private ones are not, so publishing changes what *other*
 * people can find (§5c).
 */
/** What other people have done with a tag: the three uses block making it private (§6). */
export interface TagUseByOthers {
    items: number;
    clips: number;
    /** Performers and sources they put it on. */
    describes: number;
    /** Their hearts, which go when it is made private, and do not block it. */
    hearts: number;
}

/**
 * How much of a tag's use is anybody else's (§6).
 *
 * `createdById`, not `userId`: a public assignment has no owner, so who *made* it is the only
 * thing that separates your tagging from everybody's. A row with no author at all counts as
 * somebody else's -- it predates attribution or its account is gone, and either way it is not
 * evidence that you were alone.
 */
export const usesByOthers = (tagId: string, userId: string): TagUseByOthers =>
    db
        .prepare(
            `SELECT
                (SELECT count(DISTINCT "mediaId") FROM "MediaTag"
                  WHERE "tagId" = :tagId
                    AND ("createdById" IS NULL OR "createdById" <> :userId)) AS "items",
                (SELECT count(*) FROM "ClipTag" ct JOIN "Clip" c ON c."id" = ct."clipId"
                  WHERE ct."tagId" = :tagId
                    AND (c."userId" IS NULL OR c."userId" <> :userId)) AS "clips",
                (SELECT count(*) FROM "TagKeyword"
                  WHERE "keywordId" = :tagId
                    AND ("createdById" IS NULL OR "createdById" <> :userId)) AS "describes",
                (SELECT count(*) FROM "UserTag"
                  WHERE "tagId" = :tagId AND "userId" <> :userId AND "favorite" = 1) AS "hearts"`
        )
        .get({ tagId, userId }) as TagUseByOthers;

/**
 * A tag made private is nothing at all to anybody else, their favorite included: left in place it
 * would sit invisible and come back if the tag were published again.
 */
const dropOthersMarks = (tagId: string, owner: string): void => {
    db.prepare(`DELETE FROM "UserTag" WHERE "tagId" = ? AND "userId" <> ?`).run(tagId, owner);
};

/**
 * Refuses making a tag somebody's own while it sits on anybody else's clip (§14d).
 *
 * A clip's assignments are for the clip's owner, so a private tag on another person's clip would
 * show them a name somebody chose to keep. `usesByOthers` is what the services ask
 * first; this is the guarantee underneath it.
 */
const assertNoForeignClips = (tagId: string, owner: TagOwner): void => {
    if (owner === null) {
        return;
    }

    const foreign = db
        .prepare(
            `SELECT 1 FROM "ClipTag" ct JOIN "Clip" c ON c."id" = ct."clipId"
              WHERE ct."tagId" = ? AND c."userId" IS NOT ?
              LIMIT 1`
        )
        .get(tagId, owner);

    if (foreign !== undefined) {
        throw new Error("Somebody else's clips carry this tag, so it cannot be made private");
    }
};

export const setScope = (tagId: string, owner: TagOwner): string[] =>
    db.transaction((): string[] => {
        const tag = db.prepare(`SELECT "kind" FROM "Tag" WHERE "id" = ?`).get(tagId) as
            { kind: string } | undefined;

        if (!tag) {
            throw new Error(`No such tag: ${tagId}`);
        }

        // Unpublishing a performer would make a private one by the back door -- the one path
        // that can reach a private facet without creating a tag (§6).
        assertPrivatable(tag.kind, owner);
        assertNoForeignClips(tagId, owner);

        const affected = mediaIdsWithTag(tagId);

        db.prepare(
            `UPDATE "Tag" SET "ownerId" = ?, "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = ?`
        ).run(owner, tagId);
        db.prepare(`UPDATE "MediaTag" SET "userId" = ? WHERE "tagId" = ?`).run(owner, tagId);

        if (owner !== null) dropOthersMarks(tagId, owner);

        return affected;
    })();

/**
 * Folds one tag's assignments into another and deletes it, across the two systems.
 *
 * Distinct from `mergeTags`, which refuses a cross-scope merge and should keep refusing: that
 * one is an administrator folding two shared names together, where this is the owner of a
 * private tag choosing to publish it onto a public name that already exists. The refusal
 * protects people from having their private tagging published by somebody else; it must not
 * stop them publishing it themselves.
 */
export const moveAssignments = (fromTagId: string, toTagId: string, owner: TagOwner): string[] =>
    db.transaction((): string[] => {
        assertOneRoom(fromTagId, toTagId);
        assertNoForeignClips(fromTagId, owner);

        const affected = mediaIdsWithTag(fromTagId);

        const rows = db
            .prepare(
                `SELECT "mediaId", "createdById", "source", "confidence", "position", "batchId",
                        "foundBy"
                   FROM "MediaTag" WHERE "tagId" = ?`
            )
            .all(fromTagId) as {
            mediaId: string;
            createdById: string | null;
            source: string;
            confidence: number | null;
            position: number | null;
            batchId: string | null;
            foundBy: string | null;
        }[];

        // OR IGNORE for the items that already carry the destination tag: the unique index
        // says the assignment is already there, which is the answer rather than an error.
        // Ids in JS rather than from SQL, so they stay randomUUID()-shaped like every other
        // primary key in the schema (§4).
        const insert = db.prepare(
            `INSERT OR IGNORE INTO "MediaTag"
                 ("id", "mediaId", "tagId", "userId", "createdById", "source", "confidence",
                  "position", "batchId", "foundBy")
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );

        for (const row of rows) {
            insert.run(
                randomUUID(),
                row.mediaId,
                toTagId,
                owner,
                row.createdById,
                row.source,
                row.confidence,
                row.position,
                row.batchId,
                row.foundBy
            );
        }

        // And its clips (§14d). They carry no "userId" to rewrite: the pairing is with the clip's
        // owner, which `assertNoForeignClips` has already checked against the destination.
        const clipRows = db
            .prepare(`SELECT "clipId", "position", "batchId" FROM "ClipTag" WHERE "tagId" = ?`)
            .all(fromTagId) as {
            clipId: string;
            position: number | null;
            batchId: string | null;
        }[];
        const insertClip = db.prepare(
            `INSERT OR IGNORE INTO "ClipTag" ("id", "clipId", "tagId", "position", "batchId")
             VALUES (?, ?, ?, ?, ?)`
        );

        for (const row of clipRows) {
            insertClip.run(randomUUID(), row.clipId, toTagId, row.position, row.batchId);
        }

        // Its other names follow its items. `dropClashingAliases` has already removed any the
        // destination vocabulary answers to, so nothing here can break the one-name rule.
        db.prepare(`UPDATE OR IGNORE "TagAlias" SET "tagId" = ? WHERE "tagId" = ?`).run(
            toTagId,
            fromTagId
        );

        // Into somebody's own tag, only their marks: nobody else may see where it is going.
        if (owner !== null) dropOthersMarks(fromTagId, owner);

        carryUserMarks(fromTagId, toTagId);
        carryPicture(fromTagId, toTagId);
        carryLinks(fromTagId, toTagId);
        carryKeywords(fromTagId, toTagId);

        db.prepare(`DELETE FROM "Tag" WHERE "id" = ?`).run(fromTagId);

        return affected;
    })();

export const listKinds = (
    domain: DomainKind,
    userId: string
): { kind: string; tagCount: number }[] =>
    db
        .prepare(
            `SELECT "kind", count(*) AS "tagCount" FROM "Tag"
              WHERE "domain" = ? AND ${VISIBLE_TO}
              GROUP BY "kind" ORDER BY "kind"`
        )
        .all(domain, userId) as { kind: string; tagCount: number }[];

/**
 * The tags on one item.
 *
 * Library-wide assignments plus this user's own private ones. `userId` is explicit rather
 * than ambient, per §6 — a repo that reads "the current user" from somewhere else is a repo
 * that eventually reads the wrong one.
 */
/**
 * The tags on a page of items, in one query (§14b).
 *
 * The tile shows two names and a `+3`, and the grid draws sixty tiles. Asking per tile is
 * sixty round trips against the hottest screen in the app; asking for the page's ids at once
 * is one indexed lookup. Grouped by the caller, which already has the page in hand.
 *
 * Ordered so the two that survive the cut are stable between renders rather than whatever
 * the planner happened to emit.
 *
 * **The library's assignments and the viewer's own are read as two halves**, each from the
 * unique index that holds exactly its rows and covers what is read (§20 "The disk, not the
 * CPU"). As one `"userId" IS NULL OR "userId" = ?` the planner could use neither: it ran a
 * multi-index OR whose library half, `idx_MediaTag_unique_library`, does not carry `userId` to
 * test, so every assignment on the page cost a read of its row -- 157 pages a page of sixty on
 * the production replica, against 100 split. `INDEXED BY` because each half is only that cheap
 * through its own index, and a renamed one should fail here rather than quietly read rows again.
 * `UNION ALL`, since a row is in one half or the other; the `GROUP BY` outside folds two
 * tags of one name and facet, as before.
 */
export const listForMediaIds = (
    mediaIds: string[],
    userId: string
): { mediaId: string; tagId: string; name: string; kind: string }[] => {
    if (mediaIds.length === 0) {
        return [];
    }

    const placeholders = mediaIds.map(() => "?").join(", ");

    return db
        .prepare(
            `SELECT mt."mediaId", MIN(t."id") AS "tagId", t."name", t."kind"
               FROM (SELECT "mediaId", "tagId"
                       FROM "MediaTag" INDEXED BY "idx_MediaTag_unique_library"
                      WHERE "mediaId" IN (${placeholders}) AND "userId" IS NULL
                     UNION ALL
                     SELECT "mediaId", "tagId"
                       FROM "MediaTag" INDEXED BY "idx_MediaTag_unique_user"
                      WHERE "mediaId" IN (${placeholders}) AND "userId" = ?) mt
               JOIN "Tag" t ON t."id" = mt."tagId"
              GROUP BY mt."mediaId", t."name", t."kind"
              ORDER BY t."kind", t."name" COLLATE NOCASE`
        )
        .all(...mediaIds, ...mediaIds, userId) as {
        mediaId: string;
        tagId: string;
        name: string;
        kind: string;
    }[];
};

export interface SelectionTagRow {
    tagId: string;
    kind: string;
    name: string;
    colorKey: string | null;
    /** 1 when it is the viewer's own, null when it is the library's -- the schema's NULL-as-false. */
    private: 1 | null;
    /** How many of the given items carry it. */
    count: number;
}

/**
 * Every tag a set of items carries, in both systems, with how many of them carry each.
 *
 * The question the untag dialogue asks, and the one nothing here could answer: `facetCounts`
 * takes a `MediaQuery` and a selection is a list of ids that somebody ticked.
 *
 * `json_each` rather than a placeholder per id, following `mediaRepo.listByIds`: a selection
 * runs to `BULK_ACTION_LIMIT` and binding it as parameters spends the statement's variable
 * budget on data. `listForMediaIds` above does use placeholders, and should not be copied --
 * it is handed one page of the grid, which is bounded by something much smaller.
 *
 * No `listable` filter, unlike `listByKind`. The ids arrive having already been through
 * `mediaRepo.listByIds`, which applies `listable`, `hidden` and the accessible roots; stating
 * the same rule twice is how the two come to disagree.
 */
export const listForSelection = (
    mediaIds: string[],
    userId: string,
    limit: number
): SelectionTagRow[] => {
    if (mediaIds.length === 0) {
        return [];
    }

    return db
        .prepare(
            /**
             * Counted per item, not per assignment.
             *
             * A library tag can be assigned both library-wide and privately by the same viewer
             * -- the two partial uniques on "MediaTag" permit exactly that -- and without the
             * DISTINCT an item that carries it both ways would count twice, so "on 12 of 10"
             * becomes expressible.
             *
             * The scope reported is the *tag's* (`t."ownerId"`), while what is visible is
             * decided by the *assignment* (`mt."userId"`). `assertScopeMatches` keeps the two
             * identical on every write; `listForMedia` reports it the same way.
             *
             * `private` breaks the tie that case creates: the library tag and the viewer's own
             * copy share a name and a count, so without it the order falls to the random ids
             * and the same selection lists them differently on each read. NULL sorts first, so
             * the shared tag leads and the personal copy follows it.
             */
            `SELECT t."id" AS "tagId", t."kind", t."name", t."colorKey",
                    CASE WHEN t."ownerId" IS NOT NULL THEN 1 END AS "private",
                    count(DISTINCT mt."mediaId") AS "count"
               FROM "MediaTag" mt
               JOIN "Tag" t ON t."id" = mt."tagId"
              WHERE mt."mediaId" IN (SELECT value FROM json_each(:ids))
                AND (mt."userId" IS NULL OR mt."userId" = :userId)
              GROUP BY t."id"
              ORDER BY "count" DESC, t."name" COLLATE NOCASE, "private"
              LIMIT :limit`
        )
        .all({ ids: JSON.stringify(mediaIds), userId, limit }) as SelectionTagRow[];
};

export const listForMedia = (mediaId: string, userId: string | null): MediaTagRow[] =>
    db
        .prepare(
            /**
             * One row per tag, not one per assignment.
             *
             * A library tag can be assigned both library-wide and privately by the same
             * viewer -- the two partial uniques on "MediaTag" permit exactly that -- and
             * without the grouping the item would show "beach" twice to the one person who
             * had also added it themselves. `min("userId")` is not meaningful data; it is
             * there so the group has a deterministic row to report, and `private` below is
             * the answer anyone actually wants.
             */
            `SELECT mt."tagId", t."kind", t."name", t."colorKey",
                    min(mt."source") AS "source",
                    min(mt."confidence") AS "confidence",
                    min(mt."position") AS "position",
                    min(u."displayName") AS "addedBy",
                    -- A property of the tag, not of this assignment of it: the two systems
                    -- are separate, so a tag cannot be carried both ways at once (§6).
                    CASE WHEN t."ownerId" IS NOT NULL THEN 1 END AS "private",
                    t."unnamed"
               FROM "MediaTag" mt
               JOIN "Tag" t ON t."id" = mt."tagId"
               LEFT JOIN "User" u ON u."id" = mt."createdById"
              WHERE mt."mediaId" = ?
                AND (mt."userId" IS NULL OR mt."userId" = ?)
              GROUP BY mt."tagId"
              ORDER BY t."kind", min(mt."position"), t."name" COLLATE NOCASE`
        )
        .all(mediaId, userId) as MediaTagRow[];

export interface AssignInput {
    mediaId: string;
    tagId: string;
    /**
     * Which system this assignment is in: null public, an id that person's own (§6).
     *
     * Required, with no default. It used to default to public, which was safe while only an
     * administrator could reach this and is a silent publish now that anybody can.
     */
    userId: TagOwner;
    /**
     * Who applied it.
     *
     * Separate from `userId`, which says who it is *for*. On a public tag those are no longer
     * the same fact, and without this one a collaborative vocabulary has nothing to review.
     */
    createdById: string | null;
    source?: "user" | "filename" | "scraper" | "ai" | "ocr";
    confidence?: number | null;
    position?: number | null;
    /** What found the name a person is confirming (§14i); see `TagFoundBy`. */
    foundBy?: TagFoundBy;
}

/**
 * `OR IGNORE` because the unique indexes already express "at most once per item", and
 * re-tagging something that is already tagged is a no-op, not an error the UI should show.
 */
export const assign = (input: AssignInput): void => {
    assertScopeMatches(input.tagId, input.userId, input.mediaId);

    const source = input.source ?? "user";

    db.prepare(
        `INSERT OR IGNORE INTO "MediaTag"
             ("id", "mediaId", "tagId", "userId", "createdById", "source", "confidence",
              "position", "foundBy")
         VALUES (:id, :mediaId, :tagId, :userId, :createdById, :source, :confidence, :position,
                 CASE WHEN :foundBy = 'text' THEN ${foundInTextSql(":mediaId", ":tagId")}
                      ELSE :foundBy END)`
    ).run({
        id: randomUUID(),
        mediaId: input.mediaId,
        tagId: input.tagId,
        userId: input.userId,
        createdById: input.createdById,
        source,
        confidence: input.confidence ?? null,
        position: input.position ?? null,
        // A tagger's own row says what it is in `source`; only a person confirms.
        foundBy: source === "user" ? (input.foundBy ?? null) : null,
    });
};

/**
 * The position after the last of a facet's tags on one item, within one system.
 *
 * For adding to the end. A null position sorts first, so a performer added on its own would
 * otherwise jump ahead of the ones `replaceFacet` numbered.
 */
export const nextPosition = (mediaId: string, kind: string, userId: TagOwner): number => {
    // The owner is written into the SQL, never bound as `"userId" IS ?`: each system's rows have
    // their own partial index on `mediaId` (`WHERE "userId" IS NULL` / `IS NOT NULL`), and the
    // planner can only use one when the statement itself says which. Bound, it could prove
    // neither and walked the assignments some other way -- 2.6 s inside a tag save on the NAS
    // (2026-11-28).
    const sql = `SELECT coalesce(max(mt."position") + 1, 0) AS "next"
                   FROM "MediaTag" mt
                   JOIN "Tag" t ON t."id" = mt."tagId"
                  WHERE mt."mediaId" = ? AND t."kind" = ? AND mt."userId"`;
    const row =
        userId === null
            ? db.prepare(`${sql} IS NULL`).get(mediaId, kind)
            : db.prepare(`${sql} = ?`).get(mediaId, kind, userId);

    return (row as { next: number }).next;
};

/**
 * Replaces one facet's tags on one item, in a single transaction.
 *
 * Scoped by `source` as well as by facet, which is what makes the re-runnable stages safe:
 * re-parsing filenames passes `source: "filename"` and cannot touch a tag someone typed, even
 * within the same facet on the same item.
 *
 * All-or-nothing because the intermediate state — old tags deleted, new ones not yet
 * written — is an item that has silently lost its performers, and a crash in between would
 * leave it that way permanently.
 */
/**
 * Takes one tag off one item, within one scope.
 *
 * `userId` is the audience whose assignment is being removed, not a permission check:
 * passing null removes the library's and passing an id removes that person's. Without the
 * scope an administrator untagging would silently delete other people's private assignments
 * of the same tag, which they cannot see and would never know to expect (§6).
 */
export const unassign = (mediaId: string, tagId: string, userId: string | null): number =>
    db.transaction((): number => {
        const removed = db
            .prepare(
                `DELETE FROM "MediaTag"
                  WHERE "mediaId" = ? AND "tagId" = ? AND "userId" IS ?`
            )
            .run(mediaId, tagId, userId).changes;

        if (removed > 0) {
            pruneUnused([tagId]);
        }

        return removed;
    })();

/**
 * Deletes whichever of these tags nothing refers to any more.
 *
 * Called wherever an assignment is taken away, so that removing the last use of a tag removes
 * the tag. A typo applied to one item and then taken off again otherwise lingers in every
 * suggestion list until somebody finds it on the Tags page, and a vocabulary that fills with
 * strays is the one people stop trusting the suggestions of.
 *
 * **Only tags an assignment was just taken from**, never a sweep. A tag coined on the Tags
 * page has no items yet on purpose, and deleting it the moment it was made would be deleting
 * what somebody had just asked for. A tag with aliases is kept too: somebody curated its other
 * names, which is not what a mistyped one looks like. So is one with links or keywords, for the
 * same reason, a keyword that is on a performer or a source,
 * and anybody's favourite -- a performer whose last video went to the trash is still somebody's
 * favourite performer.
 */
export const pruneUnused = (tagIds: string[]): number => {
    if (tagIds.length === 0) {
        return 0;
    }

    return db
        .prepare(
            `DELETE FROM "Tag"
              WHERE "id" IN (SELECT value FROM json_each(?))
                AND NOT EXISTS (SELECT 1 FROM "MediaTag" WHERE "tagId" = "Tag"."id")
                AND NOT EXISTS (SELECT 1 FROM "ClipTag" WHERE "tagId" = "Tag"."id")
                AND NOT EXISTS (SELECT 1 FROM "TagAlias" WHERE "tagId" = "Tag"."id")
                AND NOT EXISTS (SELECT 1 FROM "TagLink" WHERE "tagId" = "Tag"."id")
                AND NOT EXISTS (SELECT 1 FROM "TagKeyword" WHERE "tagId" = "Tag"."id")
                AND NOT EXISTS (SELECT 1 FROM "TagKeyword" WHERE "keywordId" = "Tag"."id")
                AND NOT EXISTS (SELECT 1 FROM "UserTag"
                                 WHERE "tagId" = "Tag"."id" AND "favorite" IS NOT NULL)`
        )
        .run(JSON.stringify(tagIds)).changes;
};

export const replaceFacet = (
    mediaId: string,
    kind: string,
    tagIds: string[],
    options: {
        /** Which system to replace within. Required for the reason `AssignInput.userId` is. */
        userId: TagOwner;
        createdById: string | null;
        source?: "user" | "filename" | "scraper" | "ai" | "ocr";
    }
): string[] => {
    const userId = options.userId;
    const source = options.source ?? "user";

    return db.transaction((): string[] => {
        // Only what leaves the set is deleted. Deleting the whole facet and putting back what
        // stayed used to be the same thing, until a deleted row came to mean something: a kept
        // performer's confirmed faces follow their row (§5f), and went with it.
        const removed = (
            db
                .prepare(
                    `DELETE FROM "MediaTag"
                      WHERE "mediaId" = ?
                        AND "userId" IS ?
                        AND "source" = ?
                        AND "tagId" IN (SELECT "id" FROM "Tag" WHERE "kind" = ?)
                        AND "tagId" NOT IN (SELECT value FROM json_each(?))
                  RETURNING "tagId"`
                )
                .all(mediaId, userId, source, kind, JSON.stringify(tagIds)) as { tagId: string }[]
        ).map((row) => row.tagId);
        const reorder = db.prepare(
            `UPDATE "MediaTag" SET "position" = ?
              WHERE "mediaId" = ? AND "tagId" = ? AND "userId" IS ? AND "source" = ?`
        );

        tagIds.forEach((tagId, index) => {
            // `position` orders performers within an item (§5b); it is the submitted order,
            // which is the only ordering information the caller actually has.
            reorder.run(index, mediaId, tagId, userId, source);
            assign({
                mediaId,
                tagId,
                userId,
                createdById: options.createdById,
                source,
                position: index,
            });
        });

        // After the re-assign, so a tag kept in the new set is not deleted on the way through.
        pruneUnused(removed);

        return removed;
    })();
};

/**
 * Items carrying a tag.
 *
 * Used to decide whose search documents a tag change invalidates. Callers that are about to
 * *move* assignments -- a merge -- must read this before the change, not after, or they find
 * the assignments already relocated and re-index the wrong set.
 */
export const mediaIdsWithTag = (tagId: string): string[] =>
    (
        db.prepare(`SELECT DISTINCT "mediaId" FROM "MediaTag" WHERE "tagId" = ?`).all(tagId) as {
            mediaId: string;
        }[]
    ).map((row) => row.mediaId);

/** How many items carry any of these tags, each counted once: the ones `mediaIdsWithTag` names. */
export const countItemsWithTags = (tagIds: string[]): number =>
    db
        .prepare(
            `SELECT count(DISTINCT "mediaId") FROM "MediaTag"
              WHERE "tagId" IN (SELECT value FROM json_each(?))`
        )
        .pluck()
        .get(JSON.stringify(tagIds)) as number;

/**
 * Copies one item's tag assignments onto another (§10c).
 *
 * A copy rather than a move, because the item being left behind is on its way to the trash
 * and may come back: restore promises an item returns "with everything attached to it
 * intact" (§10), and a merge that emptied it first would make that sentence false.
 *
 * Every scope travels, the library's and each viewer's private ones, because the merge runs
 * as an administrator over data they cannot see. `OR IGNORE` against the two unique indexes
 * turns "the survivor already carries this tag" into the no-op it is -- which is also what
 * makes this safe to run twice.
 *
 * `batchId` is carried over deliberately. The survivor is tagged *because* that bulk apply
 * happened, so withdrawing the batch should take this row with it; attributing it to no batch
 * would leave a tag nobody can now undo.
 *
 * **Only tags of the survivor's room** (§21). A Parlour copy of a Cellar file keeps its own
 * room's names; the Cellar's would put another room's vocabulary on it. A survivor whose room
 * cannot be read takes everything, as before rooms existed.
 */
export const copyAssignments = (fromMediaId: string, toMediaId: string): number => {
    if (fromMediaId === toMediaId) {
        return 0;
    }

    return db.transaction((): number => {
        const rows = db
            .prepare(
                `SELECT mt."tagId", mt."userId", mt."createdById", mt."source", mt."confidence",
                        mt."position", mt."batchId", mt."foundBy"
                   FROM "MediaTag" mt JOIN "Tag" t ON t."id" = mt."tagId"
                  WHERE mt."mediaId" = :from AND (:room IS NULL OR t."domain" = :room)`
            )
            .all({ from: fromMediaId, room: mediaDomain(toMediaId) }) as {
            tagId: string;
            userId: string | null;
            createdById: string | null;
            source: string;
            confidence: number | null;
            position: number | null;
            batchId: string | null;
            foundBy: string | null;
        }[];

        // Ids are generated here rather than by SQL so they stay randomUUID()-shaped like
        // every other primary key in the schema (§4).
        // Attribution travels with the row: the copy on the surviving item was applied by
        // the same person, and losing that would make a merge look like an anonymous edit.
        const insert = db.prepare(
            `INSERT OR IGNORE INTO "MediaTag"
                 ("id", "mediaId", "tagId", "userId", "createdById", "source", "confidence",
                  "position", "batchId", "foundBy")
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );

        let copied = 0;

        for (const row of rows) {
            copied += insert.run(
                randomUUID(),
                toMediaId,
                row.tagId,
                row.userId,
                row.createdById,
                row.source,
                row.confidence,
                row.position,
                row.batchId,
                row.foundBy
            ).changes;
        }

        return copied;
    })();
};

/** Whether a source's name on screen is trusted, misreadings too (§5d "A trusted source"). */
export const trustsReadings = (tagId: string): boolean =>
    db.prepare(`SELECT 1 FROM "Tag" WHERE "id" = ? AND "trustReadings" = 1`).get(tagId) !==
    undefined;

export const setTrustReadings = (tagId: string, trust: boolean): void => {
    db.prepare(
        `UPDATE "Tag" SET "trustReadings" = ?, "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = ?`
    ).run(trust ? 1 : null, tagId);
};
