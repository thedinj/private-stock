import { beforeEach, describe, expect, it, vi } from "vitest";

import {
    AuthorizationError,
    COMPANIONS_PER_KIND,
    ConflictError,
    NotFoundError,
    SELECTION_TAG_LIMIT,
    TAG_SHELF_MIX,
    tagShelfDraw,
    tagShelfLength,
    ValidationError,
    WHOLE_TRUTH_SHELVES,
    type MediaQuery,
    type TagShelfId,
} from "@private-stock/core";

import type { AuthContext } from "../auth/withAuth";

/**
 * Who may change the vocabulary, and whose tagging everybody else sees (§6).
 *
 * The schema has always had `MediaTag.userId`, the read paths have always honoured it, and
 * no write path ever set it — so every tag anybody applied was library-wide, and a library
 * shared by several people had one shared set of opinions about every item whether or not
 * they agreed. These tests are the rule that replaced that.
 *
 * Both directions matter and both fail quietly. A non-admin's tagging leaking into the
 * library changes what everyone sees with nothing on screen to say so; an administrator's
 * tagging landing in their own vocabulary means the curated names nobody else can see, and
 * the library slowly stops having any.
 */

interface TagFixture {
    id: string;
    kind: string;
    name: string;
    nameNorm: string;
    colorKey: string | null;
    description: string | null;
    ownerId: string | null;
    createdById: string | null;
    /** The room whose vocabulary it is in (§21). */
    domain: string;
    unnamed?: 1 | null;
}

interface AssignmentFixture {
    mediaId: string;
    tagId: string;
    userId: string | null;
    createdById: string | null;
    source: string;
}

let tags: TagFixture[] = [];
let assignments: AssignmentFixture[] = [];
/** Aliases, as `{ tagId, name }`. Normalised by `norm` wherever they are compared. */
let aliases: { tagId: string; name: string }[] = [];
/** Each tag's links (§6 "A tag's links"). */
let links: Map<string, string[]> = new Map();
let reindexed: string[] = [];
/** `userId:tagId` for each favourite. */
let favorites: Set<string> = new Set();
let honored: Set<string> = new Set();
/** Items the viewer's libraries actually hold. */
let visibleMedia: Set<string> = new Set();
/** What `tagRepo.companions` answers, and how often it was asked. */
let companionRows: {
    tagId: string;
    name: string;
    kind: string;
    shared: number;
    photos?: number;
    found?: number;
}[] = [];
let companionCalls = 0;
/** Each companion's own visible items, as `visibleItemCounts` would count them. */
let companionTotals: Map<string, number> = new Map();
/** What each of a tag page's library-query shelves asked for, in order. */
let shelfQueries: Partial<MediaQuery>[] = [];
/** The ids a shelf's library query answers with, given what it asked. */
let shelfAnswers: (query: Partial<MediaQuery>) => string[] = () => [];
/** Shared items per companion, as `sampleSharedMediaIds` would sample them. */
let sharedSamples: Map<string, string[]> = new Map();
/** Rows `listForSelection` should answer with, in the order the repo would. */
let selectionRows: {
    tagId: string;
    kind: string;
    name: string;
    colorKey: string | null;
    private: 1 | null;
    count: number;
}[] = [];

const norm = (name: string) => name.trim().toLowerCase();

/** The repo's `resolveName`, by name first and then by alias, within one vocabulary. */
const resolve = (domain: string, kind: string, name: string, ownerId: string | null) => {
    const inVocabulary = tags.filter(
        (row) => row.domain === domain && row.kind === kind && row.ownerId === ownerId
    );
    const named = inVocabulary.find((row) => row.nameNorm === norm(name));

    if (named) return { tag: named, via: "name" as const };

    const alias = aliases.find(
        (row) => norm(row.name) === norm(name) && inVocabulary.some((tag) => tag.id === row.tagId)
    );
    const tag = alias && tags.find((row) => row.id === alias.tagId);

    return tag ? { tag, via: "alias" as const } : undefined;
};

/** The repo's `resolveForViewer`: one person's own tag of a name, else the library's. */
const resolveForViewer = (domain: string, kind: string, name: string, userId: string) =>
    (kind === "tag" ? resolve(domain, kind, name, userId) : undefined) ??
    resolve(domain, kind, name, null);

type Vocabulary = string | null | { viewer: string };

/** Whether a tag is in what the repo was asked to read: one system, or all one person sees. */
const within = (row: TagFixture, vocabulary: Vocabulary): boolean =>
    vocabulary !== null && typeof vocabulary === "object"
        ? row.ownerId === null || row.ownerId === vocabulary.viewer
        : row.ownerId === vocabulary;

/** Coins a tag in one system: what `ensureTag` does, for the mock and for a test's fixture. */
const ensure = (
    domain: string,
    kind: string,
    name: string,
    ownerId: string | null = null,
    createdById: string | null = null,
    colorKey: string | null = null
): string => {
    const existing = tags.find(
        (row) =>
            row.domain === domain &&
            row.kind === kind &&
            row.nameNorm === norm(name) &&
            row.ownerId === ownerId
    );

    if (existing) return existing.id;

    const row: TagFixture = {
        id: `t${tags.length + 1}`,
        kind,
        name: name.trim(),
        nameNorm: norm(name),
        colorKey,
        description: null,
        ownerId,
        createdById,
        domain,
    };
    tags.push(row);

    return row.id;
};

const takenMessage = (clash: { tag: TagFixture; via: "name" | "alias" }, typed: string) =>
    clash.via === "alias"
        ? `"${typed}" is already an alias of ${clash.tag.name}`
        : `A ${clash.tag.kind} tag named "${clash.tag.name}" already exists — merge instead`;

vi.mock("./notThem", () => ({ notThem: vi.fn() }));

vi.mock("@private-stock/db", async () => {
    const { readPlanMock } = await import("./readPlanMock");
    const mocked = {
        db: {
            transaction: (fn: () => unknown) =>
                Object.assign(() => fn(), { deferred: () => fn(), immediate: () => fn() }),
        },
        // The OCR match queue's hooks (§5d): nothing here reads what they do.
        jobRepo: { enqueueKind: () => undefined },
        // Tags' pictures (§6): none here.
        tagPictureRepo: { effectiveFor: () => new Map(), carrierPictures: () => [] },
        // Keywords on performers and sources (§6): covered in the db package's own tests.
        tagKeywordRepo: {
            carriedBy: () => [],
            carriersAmong: () => new Set(),
            describedBy: () => [],
            describedCounts: () => new Map(),
        },
        keywordReachRepo: { reachOf: () => new Map(), keywordsOf: () => [] },
        tagLinkRepo: {
            linksByTag: (tagIds: string[]) =>
                new Map(tagIds.map((id) => [id, links.get(id) ?? []])),
            setLinks: (tagId: string, urls: string[]) => void links.set(tagId, urls),
        },
        ocrTagMatchRepo: {
            declineRules: () => undefined,
            pairsTouching: () => [],
            recountPending: () => 0,
        },
        isBusyError: () => false,
        userTagRepo: {
            setFavorite: (userId: string, tagId: string, favorite: boolean) => {
                if (favorite) favorites.add(`${userId}:${tagId}`);
                else favorites.delete(`${userId}:${tagId}`);
            },
            isFavorite: (userId: string, tagId: string) => favorites.has(`${userId}:${tagId}`),
            setHonored: (userId: string, tagId: string, value: boolean) => {
                if (value) {
                    favorites.add(`${userId}:${tagId}`);
                    honored.add(`${userId}:${tagId}`);
                } else honored.delete(`${userId}:${tagId}`);
            },
            isHonored: (userId: string, tagId: string) => honored.has(`${userId}:${tagId}`),
            honoredTags: (_domain: string, userId: string) =>
                [...honored]
                    .filter((key) => key.startsWith(`${userId}:`))
                    .map((key) => ({ tagId: key.slice(userId.length + 1), kind: "performer" })),
        },
        tagRepo: {
            findById: (id: string) => tags.find((row) => row.id === id),
            listForSelection: (mediaIds: string[], _userId: string, limit: number) =>
                mediaIds.length === 0 ? [] : selectionRows.slice(0, limit),
            ensureTag: ensure,
            resolveForViewer,
            ensureForViewer: (domain: string, kind: string, name: string, userId: string) => {
                const known = resolveForViewer(domain, kind, name, userId);

                if (known) return { id: known.tag.id, ownerId: known.tag.ownerId };

                const ownerId = kind === "tag" ? userId : null;

                return { id: ensure(domain, kind, name, ownerId, userId), ownerId };
            },
            updateTag: (
                id: string,
                input: { name?: string; kind?: string; description?: string; unnamed?: boolean }
            ) => {
                const row = tags.find((entry) => entry.id === id);

                if (!row) return;
                if (input.kind !== undefined) row.kind = input.kind;
                if (input.name !== undefined) {
                    row.name = input.name;
                    row.nameNorm = norm(input.name);
                }
                if (input.description !== undefined) row.description = input.description;
                if (input.unnamed !== undefined) row.unnamed = input.unnamed ? 1 : null;
            },
            removeTag: (id: string) => {
                tags = tags.filter((row) => row.id !== id);
                assignments = assignments.filter((row) => row.tagId !== id);
            },
            mergeTags: (
                sourceId: string,
                targetId: string,
                options: { keepAlias?: boolean } = {}
            ) => {
                const source = tags.find((row) => row.id === sourceId);

                assignments = assignments.map((row) =>
                    row.tagId === sourceId ? { ...row, tagId: targetId } : row
                );
                aliases = aliases.map((row) =>
                    row.tagId === sourceId ? { ...row, tagId: targetId } : row
                );
                if (options.keepAlias && source)
                    aliases.push({ tagId: targetId, name: source.name });
                tags = tags.filter((row) => row.id !== sourceId);

                return 1;
            },
            resolveName: resolve,
            nameTakenMessage: takenMessage,
            aliasesByTag: (tagIds: string[]) =>
                new Map(
                    tagIds.map((id) => [
                        id,
                        aliases
                            .filter((row) => row.tagId === id)
                            .map((row) => row.name)
                            .sort(),
                    ])
                ),
            setAliases: (tagId: string, names: string[]) => {
                const tag = tags.find((row) => row.id === tagId)!;
                const wanted = [
                    ...new Map(
                        names
                            .filter((name) => norm(name) !== tag.nameNorm)
                            .map((name) => [norm(name), name.trim()])
                    ).values(),
                ];

                for (const name of wanted) {
                    const clash = resolve(tag.domain, tag.kind, name, tag.ownerId);

                    if (clash && clash.tag.id !== tagId) {
                        throw new ConflictError(takenMessage(clash, name));
                    }
                }

                aliases = [
                    ...aliases.filter((row) => row.tagId !== tagId),
                    ...wanted.map((name) => ({ tagId, name })),
                ];
            },
            dropClashingAliases: () => 0,
            listByKind: (domain: string, kind: string, vocabulary: Vocabulary) =>
                tags
                    .filter(
                        (row) =>
                            row.domain === domain && row.kind === kind && within(row, vocabulary)
                    )
                    .map((row) => ({ ...row, mediaCount: 0 })),
            listKinds: (domain: string, userId: string) =>
                [
                    ...new Set(
                        tags
                            .filter((row) => row.domain === domain)
                            .filter((row) => row.ownerId === null || row.ownerId === userId)
                            .map((row) => row.kind)
                    ),
                ].map((kind) => ({ kind, tagCount: 1 })),
            listForMedia: (mediaId: string, userId: string | null) =>
                assignments
                    .filter(
                        (row) =>
                            row.mediaId === mediaId &&
                            (row.userId === null || row.userId === userId)
                    )
                    .map((row) => {
                        const tag = tags.find((entry) => entry.id === row.tagId)!;

                        return {
                            tagId: row.tagId,
                            kind: tag.kind,
                            name: tag.name,
                            colorKey: tag.colorKey,
                            source: row.source,
                            confidence: null,
                            position: null,
                            private: row.userId === null ? null : 1,
                        };
                    }),
            assign: (input: {
                mediaId: string;
                tagId: string;
                userId: string | null;
                createdById: string | null;
                source?: string;
            }) => {
                assignments.push({
                    mediaId: input.mediaId,
                    tagId: input.tagId,
                    userId: input.userId,
                    createdById: input.createdById,
                    source: input.source ?? "user",
                });
            },
            nextPosition: () => 0,
            unassign: (mediaId: string, tagId: string, userId: string | null) => {
                const before = assignments.length;

                assignments = assignments.filter(
                    (row) =>
                        !(row.mediaId === mediaId && row.tagId === tagId && row.userId === userId)
                );

                return before - assignments.length;
            },
            replaceFacet: (
                mediaId: string,
                kind: string,
                tagIds: string[],
                options: { userId: string | null; createdById: string | null; source?: string }
            ) => {
                const userId = options.userId;
                const inFacet = (row: (typeof assignments)[number]): boolean => {
                    const tag = tags.find((entry) => entry.id === row.tagId);

                    return row.mediaId === mediaId && tag?.kind === kind && row.userId === userId;
                };
                const removed = assignments
                    .filter((row) => inFacet(row) && !tagIds.includes(row.tagId))
                    .map((row) => row.tagId);

                assignments = assignments.filter((row) => !inFacet(row));

                tagIds.forEach((tagId) =>
                    assignments.push({
                        mediaId,
                        tagId,
                        userId,
                        createdById: options.createdById,
                        source: options.source ?? "user",
                    })
                );

                return removed;
            },
            countItemsWithTags: (tagIds: string[]) =>
                new Set(
                    assignments
                        .filter((row) => tagIds.includes(row.tagId))
                        .map((row) => row.mediaId)
                ).size,
            mediaIdsWithTag: (tagId: string) =>
                assignments.filter((row) => row.tagId === tagId).map((row) => row.mediaId),
            /**
             * The filter panel reads the vocabulary rather than scanning the library (§20), so
             * this is on the tag repo now. Empty here: what this file tests is who may
             * write to which system, and the facet reads have their own tests against a real
             * database, where an in-memory stub would only restate the fixture back at itself.
             */
            listFacetValues: () => [],
            /** Every tag of the vocabulary with an assignment, as the browse query would. */
            browseTags: (domain: string, vocabulary: Vocabulary) => {
                const rows = tags
                    .filter((row) => row.domain === domain && within(row, vocabulary))
                    .filter((row) => assignments.some((a) => a.tagId === row.id))
                    .map((row) => ({
                        ...row,
                        videoCount: 1,
                        imageCount: 0,
                        aliases: aliases
                            .filter((alias) => alias.tagId === row.id)
                            .map((alias) => alias.name),
                        favorite: null,
                    }));

                return {
                    rows,
                    hasMore: false,
                    tally: { total: rows.length, unfiltered: rows.length, counts: {} },
                };
            },
            sampleMediaIdsByTag: (tagIds: string[]) =>
                new Map(
                    tagIds.map((tagId) => [
                        tagId,
                        assignments.filter((row) => row.tagId === tagId).map((row) => row.mediaId),
                    ])
                ),
            countByKind: () => ({ videoCount: 1, imageCount: 0 }),
            ratingCounts: () => ({
                rating1: 0,
                rating2: 0,
                rating3: 0,
                rating4: 0,
                rating5: 0,
                unwatched: 0,
                lastViewedAt: null,
            }),
            roomRatingCounts: () => ({
                rating1: 0,
                rating2: 0,
                rating3: 0,
                rating4: 0,
                rating5: 0,
                unwatched: 0,
                lastViewedAt: null,
            }),
            companions: () => {
                companionCalls++;

                return companionRows;
            },
            visibleItemCounts: (tagIds: string[]) =>
                new Map(
                    tagIds
                        .filter((id) => companionTotals.has(id))
                        .map((id) => [id, companionTotals.get(id) as number])
                ),
            sampleSharedMediaIds: (_tagId: string, companionIds: string[]) =>
                new Map(companionIds.map((id) => [id, sharedSamples.get(id) ?? []])),
            listVocabulary: (
                domain: string,
                vocabulary: Vocabulary,
                options: { limit: number; offset: number }
            ) => {
                const rows = tags
                    .filter((row) => row.domain === domain && within(row, vocabulary))
                    .map((row) => ({ ...row, mediaCount: 0, createdBy: null }));

                return {
                    rows: rows.slice(options.offset, options.offset + options.limit),
                    total: rows.length,
                };
            },
            usesByOthers: (tagId: string, userId: string) => ({
                items: assignments.filter(
                    (row) => row.tagId === tagId && row.createdById !== userId
                ).length,
                clips: 0,
                describes: 0,
                hearts: 0,
            }),
            setScope: (tagId: string, owner: string | null) => {
                const tag = tags.find((row) => row.id === tagId);

                if (tag) tag.ownerId = owner;
                assignments = assignments.map((row) =>
                    row.tagId === tagId ? { ...row, userId: owner } : row
                );

                return assignments.filter((row) => row.tagId === tagId).map((row) => row.mediaId);
            },
            moveAssignments: (fromTagId: string, toTagId: string, owner: string | null) => {
                const moved = assignments
                    .filter((row) => row.tagId === fromTagId)
                    .map((row) => row.mediaId);

                assignments = assignments.map((row) =>
                    row.tagId === fromTagId ? { ...row, tagId: toTagId, userId: owner } : row
                );
                tags = tags.filter((row) => row.id !== fromTagId);

                return moved;
            },
        },
        mediaRepo: {
            findDetail: () => ({ id: "m1" }),
            /** Only the ids the fixture admits exist, which is how an unreachable one is tested. */
            listByIds: (ids: string[]) =>
                ids.filter((id) => visibleMedia.has(id)).map((id) => ({ id })),
            facetCountsForTags: () => [],
        },
        searchRepo: {
            requestReindex: (ids: string[]) => {
                reindexed.push(...ids);
            },
        },
        changeLogRepo: { record: () => undefined },
    };

    return {
        ...mocked,
        ...(await readPlanMock({
            mediaRepo: mocked.mediaRepo,
            tagRepo: mocked.tagRepo,
            tagKeywordRepo: mocked.tagKeywordRepo,
            keywordReachRepo: mocked.keywordReachRepo,
            tagLinkRepo: mocked.tagLinkRepo,
            tagPictureRepo: mocked.tagPictureRepo,
            userTagRepo: mocked.userTagRepo,
        })),
    };
});

/** Tiles as the ids alone; what a tile looks like is `mediaService`'s business, not this. */
vi.mock("./mediaService", () => ({
    // Read plans, as the real ones are (`listPage`, `listMediaReads`), with no reads of their own.
    listPage: function* (rows: { id: string }[]) {
        return rows.map((row) => ({ id: row.id }));
    },
    listMediaReads: function* (query: Partial<MediaQuery>) {
        shelfQueries.push(query);
        return { items: shelfAnswers(query).map((id) => ({ id })) };
    },
}));

const {
    applyTags,
    browseTags,
    getTagCompanions,
    getTagProfile,
    setTagMarks,
    honoredTags,
    createTag,
    countSelectionItems,
    deleteTag,
    deleteTags,
    getMediaTags,
    listSelectionTags,
    listTags,
    listVocabulary,
    mergeTags,
    previewTagMove,
    publishTag,
    publishTags,
    unpublishTag,
    updateTag,
} = await import("./tagService");

const ADMIN = {
    userId: "admin",
    accessibleRootIds: ["root"],
    domain: "cellar",
    scopes: ["admin"],
} as unknown as AuthContext;

const ANNA = {
    userId: "anna",
    accessibleRootIds: ["root"],
    domain: "cellar",
    scopes: [],
} as unknown as AuthContext;
const BEN = {
    userId: "ben",
    accessibleRootIds: ["root"],
    domain: "cellar",
    scopes: [],
} as unknown as AuthContext;
/** Anna again, in the Parlour (§21). */
const ANNA_HOME = { ...ANNA, domain: "family" } as unknown as AuthContext;

interface Seed {
    kind: string;
    name: string;
    scope: "public" | "private";
}

/** A tag already in one system or the other, however it came to be there. */
const coin = ({ kind, name, scope }: Seed, auth: AuthContext): { id: string } => ({
    id: ensure(
        auth.domain as string,
        kind,
        name,
        scope === "private" ? auth.userId : null,
        auth.userId
    ),
});

/** The same, and put on an item by the person it is resolved for. */
const put = (
    mediaId: string,
    { names, ...seed }: Omit<Seed, "name"> & { names: string[] },
    auth: AuthContext
): void => {
    for (const name of names) coin({ ...seed, name }, auth);
    applyTags(mediaId, { kind: seed.kind, names, mode: "add" }, auth);
};

/** What the library sees: assignments with no owner. */
const libraryTags = (mediaId: string) =>
    assignments
        .filter((row) => row.mediaId === mediaId && row.userId === null)
        .map((row) => tags.find((tag) => tag.id === row.tagId)!.name);

beforeEach(() => {
    tags = [];
    assignments = [];
    aliases = [];
    links = new Map();
    reindexed = [];
    favorites = new Set();
    honored = new Set();
    visibleMedia = new Set(["m1", "m2"]);
    selectionRows = [];
    companionRows = [];
    companionCalls = 0;
    shelfQueries = [];
    shelfAnswers = () => [];
    sharedSamples = new Map();
    companionTotals = new Map();
});

describe("the OCR rules after a tag save", () => {
    /**
     * A save declined every accepted rule of the facet whose tag the item lacked -- adding one
     * performer told every other rule owed to the item that it had been turned down there, and
     * none of them would ever apply it. Only what the save took off is declined now.
     */
    it("declines only what the save took off", async () => {
        const { ocrTagMatchRepo } = await import("@private-stock/db");
        const decline = vi.spyOn(ocrTagMatchRepo, "declineRules");

        applyTags("m1", { kind: "performer", names: ["Ada"], mode: "add" }, ADMIN);
        expect(decline).toHaveBeenLastCalledWith(["m1"], [], "performer");

        const ada = tags.find((tag) => tag.name === "Ada")!;
        applyTags("m1", { kind: "performer", names: [], mode: "replace" }, ADMIN);
        expect(decline).toHaveBeenLastCalledWith(["m1"], [ada.id], "performer");

        decline.mockRestore();
    });
});

describe("applying a tag", () => {
    const add = (mediaId: string, names: string[], auth: AuthContext, kind = "tag") =>
        applyTags(mediaId, { kind, names, mode: "add" }, auth);
    const remove = (names: string[], auth: AuthContext, notThem?: boolean) =>
        applyTags("m1", { kind: "tag", names, mode: "remove", notThem }, auth);
    const share = (name: string) => coin({ kind: "tag", name, scope: "public" }, ADMIN).id;
    const seen = (auth: AuthContext) =>
        getMediaTags("m1", auth)
            .map((tag) => tag.name)
            .sort();

    /**
     * The rule this group is about (§6 "One keyword box"): nobody is asked who a keyword is for.
     * A new one is its writer's own, an administrator's too, until it is published on purpose.
     */
    it("keeps a new keyword to whoever typed it, administrator or not", () => {
        add("m1", ["To cut"], ADMIN);
        add("m1", ["Slow"], ANNA);

        expect(libraryTags("m1")).toEqual([]);
        expect(seen(ADMIN)).toEqual(["To cut"]);
        expect(seen(ANNA)).toEqual(["Slow"]);
        expect(seen(BEN)).toEqual([]);
    });

    it("uses the library's keyword when the writer has none of that name", () => {
        share("Drama");
        add("m1", ["drama"], ANNA);

        expect(tags).toHaveLength(1);
        expect(libraryTags("m1")).toEqual(["Drama"]);
        expect(seen(BEN)).toEqual(["Drama"]);
        // Attribution: a shared tag's only record of where it came from.
        expect(assignments[0].createdById).toBe("anna");
    });

    it("means the writer's own when the library has the name too", () => {
        share("Beach");
        coin({ kind: "tag", name: "Beach", scope: "private" }, ANNA);
        add("m1", ["beach"], ANNA);

        expect(libraryTags("m1")).toEqual([]);
        expect(getMediaTags("m1", ANNA).map((tag) => tag.private)).toEqual([true]);
    });

    it("coins a performer for everybody, since only a keyword can be private", () => {
        add("m1", ["Jane"], ANNA, "performer");

        expect(tags[0].ownerId).toBeNull();
        expect(seen(BEN)).toEqual(["Jane"]);
    });

    it("hides a private name from everybody else's vocabulary", () => {
        add("m1", ["Gift ideas"], ANNA);
        share("Beach");

        expect(listTags("tag", BEN).map((tag) => tag.name)).toEqual(["Beach"]);
        expect(listTags("tag", ANNA).map((tag) => [tag.name, tag.private])).toEqual([
            ["Gift ideas", true],
            ["Beach", false],
        ]);
    });

    it("gives two people the same private name without either taking it from the other", () => {
        add("m1", ["Beach"], ANNA);
        add("m1", ["Beach"], BEN);

        // A single UNIQUE (kind, nameNorm) would have let whoever typed it first own the
        // name for everybody. The two partial uniques are what make this work.
        expect(tags.map((tag) => tag.ownerId).sort()).toEqual(["anna", "ben"]);
    });

    it("replaces the whole of what the writer sees, and nothing they do not", () => {
        share("Drama");
        share("Thriller");
        add("m1", ["Drama", "Slow"], ANNA);
        add("m1", ["Bens"], BEN);

        applyTags("m1", { kind: "tag", names: ["Thriller", "Mine"], mode: "replace" }, ANNA);

        expect(seen(ANNA)).toEqual(["Mine", "Thriller"]);
        expect(seen(BEN)).toEqual(["Bens", "Thriller"]);
    });

    it("says which tags on an item the viewer alone can see", () => {
        share("Drama");
        add("m1", ["Drama", "Slow"], ANNA);

        expect(
            Object.fromEntries(getMediaTags("m1", ANNA).map((tag) => [tag.name, tag.private]))
        ).toEqual({ Drama: false, Slow: true });
    });

    /**
     * The item page's box sends one chip per request. Removing only what is named is what keeps
     * two quick edits from erasing each other, which "replace" with a stale list did.
     */
    it("removes one name and leaves the rest of the facet alone", () => {
        add("m1", ["Drama", "Slow"], ANNA);
        remove(["drama"], ANNA);

        expect(seen(ANNA)).toEqual(["Slow"]);
    });

    it("removes the tag the chip was, when an item carries both of a name", () => {
        const shared = share("Beach");
        add("m1", ["Beach"], BEN);
        add("m1", [], ANNA);
        coin({ kind: "tag", name: "Beach", scope: "private" }, ANNA);
        add("m1", ["Beach"], ANNA);

        applyTags("m1", { kind: "tag", names: [], tagIds: [shared], mode: "remove" }, ANNA);

        expect(libraryTags("m1")).toEqual([]);
        expect(getMediaTags("m1", ANNA).map((tag) => tag.private)).toEqual([true]);
    });

    it("removes the library's by name when that is the one the item carries", () => {
        share("Beach");
        add("m1", ["Beach"], BEN);
        coin({ kind: "tag", name: "Beach", scope: "private" }, ANNA);

        remove(["Beach"], ANNA);

        expect(libraryTags("m1")).toEqual([]);
    });

    it("does not take off somebody else's private tag by its id", () => {
        add("m1", ["Gifts"], ANNA);

        applyTags("m1", { kind: "tag", names: [], tagIds: [tags[0].id], mode: "remove" }, BEN);

        expect(seen(ANNA)).toEqual(["Gifts"]);
    });

    it("removes a suggestion as well as a typed tag", () => {
        add("m1", ["Drama"], ANNA);
        assignments[0].source = "ai";
        remove(["Drama"], ANNA);

        expect(seen(ANNA)).toEqual([]);
    });

    /** The item page's two choices on a performer (§5f "People in this item"). */
    it("says not them on a removal unless asked only to take the tag off", async () => {
        const { notThem } = await import("./notThem");

        vi.mocked(notThem).mockClear();
        add("m1", ["Drama"], ANNA);
        remove(["Drama"], ANNA, false);

        expect(seen(ANNA)).toEqual([]);
        expect(notThem).not.toHaveBeenCalled();

        add("m1", ["Drama"], ANNA);
        remove(["Drama"], ANNA);

        expect(notThem).toHaveBeenCalledTimes(1);
    });

    it("does not coin a name it is asked to remove", () => {
        add("m1", ["Slow"], ANNA);
        remove(["Nope"], ANNA);

        expect(tags.map((tag) => tag.name)).toEqual(["Slow"]);
    });
});

describe("coining a tag directly", () => {
    it("makes a keyword its writer's own, and anything else the library's", () => {
        expect(createTag({ kind: "tag", name: "To watch" }, ADMIN).private).toBe(true);
        expect(createTag({ kind: "performer", name: "Jane" }, ANNA).private).toBe(false);
    });

    it("refuses a name the writer already sees, and only those", () => {
        coin({ kind: "tag", name: "Beach", scope: "private" }, ANNA);
        coin({ kind: "tag", name: "Noir", scope: "public" }, ADMIN);

        // Anna's private "Beach" must not stop anybody else coining theirs, nor tell them of it.
        expect(() => createTag({ kind: "tag", name: "Beach" }, BEN)).not.toThrow();
        expect(() => createTag({ kind: "tag", name: "beach" }, ANNA)).toThrow(ConflictError);
        expect(() => createTag({ kind: "tag", name: "Noir" }, ANNA)).toThrow(ConflictError);
    });
});

describe("curating the vocabulary", () => {
    const library = () => coin({ kind: "genre", name: "Drama", scope: "public" }, ADMIN).id;
    const annas = () => coin({ kind: "genre", name: "Mine", scope: "private" }, ANNA).id;

    it("lets only an administrator rename or delete a library tag", () => {
        const id = library();

        expect(() => updateTag(id, { name: "Dramatic" }, ANNA)).toThrow(AuthorizationError);
        expect(() => deleteTag(id, ANNA)).toThrow(AuthorizationError);
        expect(() => updateTag(id, { name: "Dramatic" }, ADMIN)).not.toThrow();
    });

    it("lets its owner rename or delete a private tag", () => {
        const id = annas();

        expect(() => updateTag(id, { name: "Ours" }, ANNA)).not.toThrow();
        expect(() => deleteTag(id, ANNA)).not.toThrow();
    });

    it("hides somebody else's private tag from everyone, administrators included", () => {
        const id = annas();

        // Not-found rather than forbidden: forbidden would confirm it exists, which is half
        // of what was being kept private. And the administrator gets the same answer Ben
        // does -- `admin` manages the library, not other people's collections (§6), the
        // same line playlists and saved filters draw.
        expect(() => updateTag(id, { name: "Theirs" }, BEN)).toThrow(NotFoundError);
        expect(() => deleteTag(id, BEN)).toThrow(NotFoundError);
        expect(() => updateTag(id, { name: "Ours" }, ADMIN)).toThrow(NotFoundError);
        expect(() => deleteTag(id, ADMIN)).toThrow(NotFoundError);
    });

    it("refuses to merge across vocabularies", () => {
        const shared = library();
        const mine = annas();

        // Folding a private tag into the library's publishes every item somebody had kept
        // to themselves; the other direction takes a shared name away from everybody else.
        // Neither is what the person clicking "merge" is asking for.
        expect(() => mergeTags(mine, shared, ADMIN)).toThrow();
        expect(() => mergeTags(shared, mine, ANNA)).toThrow();
    });

    it("merges within one vocabulary", () => {
        const a = coin({ kind: "genre", name: "Sci-fi", scope: "private" }, ANNA).id;
        const b = coin({ kind: "genre", name: "Science fiction", scope: "private" }, ANNA).id;

        mergeTags(a, b, ANNA);

        expect(tags.map((tag) => tag.name)).toEqual(["Science fiction"]);
    });
});

describe("mystery performers", () => {
    const mystery = (): string => {
        const id = coin({ kind: "performer", name: "Rose", scope: "public" }, ADMIN).id;

        expect(updateTag(id, { unnamed: true }, ADMIN).unnamed).toBe(true);

        return id;
    };

    it("stay unnamed when their label changes, and are named only on purpose", () => {
        const id = mystery();

        expect(updateTag(id, { name: "Rose Tattoo" }, ADMIN).unnamed).toBe(true);

        const named = updateTag(
            id,
            { name: "Jane Doe", unnamed: false, keepOldNameAsAlias: true },
            ADMIN
        );

        expect(named).toMatchObject({ name: "Jane Doe", unnamed: false, aliases: [] });
    });

    it("cannot be named with one of the app's own labels", () => {
        const id = mystery();

        updateTag(id, { name: "Mystery Performer 14" }, ADMIN);

        expect(() => updateTag(id, { unnamed: false }, ADMIN)).toThrow("real name");
    });

    it("are library performers and nothing else", () => {
        const source = coin({ kind: "source", name: "Site", scope: "public" }, ADMIN).id;
        const mine = coin({ kind: "tag", name: "Mine", scope: "private" }, ANNA).id;

        expect(() => updateTag(source, { unnamed: true }, ADMIN)).toThrow("library performer");
        expect(() => updateTag(mine, { unnamed: true }, ANNA)).toThrow("library performer");
    });
});

describe("moving a tag between the two systems", () => {
    /**
     * The owner's call, and nobody else's — an administrator included.
     *
     * `admin` curates the library; moving somebody's private tag into it is a decision about
     * their collection rather than about the library (§6). Not-found rather than forbidden,
     * like every other read of a private tag: forbidden confirms it exists.
     */
    it("refuses to publish a tag that is not yours", () => {
        put("m1", { kind: "tag", names: ["Mine"], scope: "private" }, ANNA);

        expect(() => publishTag(tags[0].id, BEN)).toThrow(NotFoundError);
        expect(() => publishTag(tags[0].id, ADMIN)).toThrow(NotFoundError);
    });

    it("publishes your own, with everything you put it on", () => {
        put("m1", { kind: "tag", names: ["Mine"], scope: "private" }, ANNA);

        expect(publishTag(tags[0].id, ANNA)).toEqual({ affected: 1 });
        expect(tags[0].ownerId).toBeNull();
        expect(libraryTags("m1")).toEqual(["Mine"]);
    });

    /**
     * Publishing is the one vocabulary change that reaches people who were not looking at it:
     * public tags are in the search document and private ones are not (§5c).
     */
    it("rebuilds the search document for the items it published", () => {
        put("m1", { kind: "tag", names: ["Mine"], scope: "private" }, ANNA);
        reindexed = [];
        publishTag(tags[0].id, ANNA);

        expect(reindexed).toContain("m1");
    });

    /**
     * A name already taken in the public vocabulary is not a failure. The items end up tagged
     * either way, which is what was asked for, and the name everybody already uses survives.
     */
    it("folds into the public tag when the name is taken", () => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ADMIN);
        put("m2", { kind: "tag", names: ["Beach"], scope: "private" }, ANNA);

        const mine = tags.find((tag) => tag.ownerId === "anna")!;

        expect(publishTag(mine.id, ANNA)).toMatchObject({ affected: 1 });
        expect(tags.filter((tag) => tag.nameNorm === "beach")).toHaveLength(1);
        expect(libraryTags("m2")).toEqual(["Beach"]);
    });

    it("unpublishes one only you have used", () => {
        put("m1", { kind: "tag", names: ["Mine"], scope: "public" }, ANNA);

        expect(unpublishTag(tags[0].id, ANNA)).toEqual({ affected: 1 });
        expect(tags[0].ownerId).toBe("anna");
        expect(libraryTags("m1")).toEqual([]);
    });

    /**
     * The rule that keeps unpublishing safe. Once somebody else has used the tag, taking it
     * private removes a shared name from everybody and strands their work — the same objection
     * `mergeTags` raises against folding the library's tag into a private one.
     */
    it("refuses once somebody else has used it", () => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ANNA);
        put("m2", { kind: "tag", names: ["Beach"], scope: "public" }, BEN);

        expect(() => unpublishTag(tags[0].id, ANNA)).toThrow(ConflictError);
    });

    it("joins your own of the same name, as publishing joins the library's", () => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "private" }, ANNA);
        const mine = tags[0].id;
        const shared = coin({ kind: "tag", name: "Beach", scope: "public" }, ANNA).id;
        assignments.push({
            mediaId: "m2",
            tagId: shared,
            userId: null,
            createdById: "anna",
            source: "user",
        });

        expect(previewTagMove(shared, ANNA).joins).toBe("Beach");
        expect(unpublishTag(shared, ANNA)).toEqual({ affected: 1, foldedInto: mine });
        expect(tags.map((tag) => tag.id)).toEqual([mine]);
        expect(libraryTags("m2")).toEqual([]);
    });

    it("says what stands in the way, to its coiner alone", () => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ANNA);
        put("m2", { kind: "tag", names: ["Beach"], scope: "public" }, BEN);

        expect(previewTagMove(tags[0].id, ANNA)).toEqual({
            joins: null,
            others: { items: 1, clips: 0, describes: 0, hearts: 0 },
        });
        expect(() => previewTagMove(tags[0].id, BEN)).toThrow(NotFoundError);
        expect(() => previewTagMove(tags[0].id, ADMIN)).toThrow(NotFoundError);
    });

    it("previews a publish for its owner alone, and names the shared one it would join", () => {
        const shared = coin({ kind: "tag", name: "Beach", scope: "public" }, ADMIN).id;
        const mine = coin({ kind: "tag", name: "beach", scope: "private" }, ANNA).id;

        expect(previewTagMove(mine, ANNA).joins).toBe("Beach");
        expect(() => previewTagMove(mine, ADMIN)).toThrow(NotFoundError);
        expect(publishTag(mine, ANNA)).toEqual({ affected: 0, foldedInto: shared });
    });

    /**
     * Nobody else having used a tag does not make it yours. Without this, anybody could take a
     * name somebody else had just coined out of the library before it was ever applied.
     */
    it("refuses a tag somebody else coined, even one nobody has used", () => {
        coin({ kind: "tag", name: "Road trip", scope: "public" }, ADMIN);

        expect(() => unpublishTag(tags[0].id, ANNA)).toThrow(NotFoundError);
        expect(tags[0].ownerId).toBeNull();
    });
});

describe("changing several tags at once", () => {
    const idOf = (name: string) => tags.find((tag) => tag.name === name)!.id;

    beforeEach(() => {
        put("m1", { kind: "tag", names: ["One", "Two"], scope: "private" }, ANNA);
        put("m2", { kind: "tag", names: ["Two"], scope: "private" }, ANNA);
        put("m2", { kind: "tag", names: ["Shared"], scope: "public" }, ADMIN);
    });

    it("counts the items they are on once each, and says nothing of anybody else's", () => {
        const ids = [idOf("One"), idOf("Two")];

        expect(countSelectionItems(ids, ANNA)).toEqual({ items: 2 });
        expect(countSelectionItems(ids, BEN)).toEqual({ items: 0 });
    });

    it("deletes all of them, and rebuilds each item once", () => {
        reindexed = [];

        expect(deleteTags([idOf("One"), idOf("Two"), idOf("One")], ANNA)).toEqual({
            tags: 2,
            affected: 2,
        });
        expect(tags.map((tag) => tag.name)).toEqual(["Shared"]);
        expect([...reindexed].sort()).toEqual(["m1", "m2"]);
    });

    it("deletes none when one is not theirs to delete", () => {
        expect(() => deleteTags([idOf("One"), idOf("Shared")], ANNA)).toThrow(AuthorizationError);
        expect(() => deleteTags([idOf("Shared"), idOf("One")], ADMIN)).toThrow(NotFoundError);
        expect(tags).toHaveLength(3);
    });

    it("publishes their own, and none when one is somebody else's", () => {
        put("m3", { kind: "tag", names: ["Bens"], scope: "private" }, BEN);

        expect(() => publishTags([idOf("One"), idOf("Bens")], ANNA)).toThrow(NotFoundError);
        expect(libraryTags("m1")).toEqual([]);
        expect(publishTags([idOf("One"), idOf("Two")], ANNA)).toEqual({ tags: 2, affected: 2 });
        expect(libraryTags("m1").sort()).toEqual(["One", "Two"]);
    });
});

describe("reading a vocabulary", () => {
    it("gives the public one to anybody", () => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ANNA);

        expect(
            listVocabulary({ scope: "public", limit: 50, offset: 0 }, BEN).tags.map((t) => t.name)
        ).toEqual(["Beach"]);
    });

    it("gives everything the reader can see when it is not asked for one system", () => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ANNA);
        put("m1", { kind: "tag", names: ["Mine"], scope: "private" }, ANNA);
        const read = (auth: AuthContext) =>
            listVocabulary({ limit: 50, offset: 0 }, auth).tags.map((t) => [t.name, t.private]);

        expect(read(ANNA)).toEqual([
            ["Beach", false],
            ["Mine", true],
        ]);
        expect(read(BEN)).toEqual([["Beach", false]]);
    });

    /** The private scope resolves to the caller, so it can never name anybody else. */
    it("gives the private one only to its owner", () => {
        put("m1", { kind: "tag", names: ["Mine"], scope: "private" }, ANNA);

        expect(listVocabulary({ scope: "private", limit: 50, offset: 0 }, ANNA).tags).toHaveLength(
            1
        );
        expect(listVocabulary({ scope: "private", limit: 50, offset: 0 }, BEN).tags).toEqual([]);
    });
});

describe("what a selection carries", () => {
    const row = (name: string, owner: 1 | null, count: number) => ({
        tagId: `t-${name}`,
        kind: "tag",
        name,
        colorKey: null,
        private: owner,
        count,
    });

    it("counts only the items the viewer can see", () => {
        selectionRows = [row("Beach", null, 1)];

        // The denominator of "on 1 of 2" has to be what was counted. An id on a library this
        // account was never granted is in no count, and including it in the total presents a
        // number that is wrong as though it were exact.
        expect(listSelectionTags(["m1", "elsewhere"], ANNA).selected).toBe(1);
    });

    it("reports the scope from the tag rather than from the request", () => {
        selectionRows = [row("Mine", 1, 2), row("Shared", null, 2)];

        expect(listSelectionTags(["m1", "m2"], ANNA).tags.map((tag) => tag.scope)).toEqual([
            "private",
            "public",
        ]);
    });

    it("says when there is more than it will name, without naming it", () => {
        selectionRows = Array.from({ length: SELECTION_TAG_LIMIT + 1 }, (_, index) =>
            row(`Tag ${index}`, null, 1)
        );

        const result = listSelectionTags(["m1"], ANNA);

        // A list somebody cannot see the end of is a tag they cannot remove, so the overflow
        // is reported -- and the row that proved it exists is not passed off as part of the
        // list.
        expect(result.tags).toHaveLength(SELECTION_TAG_LIMIT);
        expect(result.truncated).toBe(true);
    });

    it("answers a selection of nothing visible without a list", () => {
        visibleMedia = new Set();
        selectionRows = [row("Beach", null, 1)];

        expect(listSelectionTags(["gone"], ANNA)).toEqual({
            tags: [],
            selected: 0,
            truncated: false,
        });
    });
});

describe("aliases", () => {
    const givenJane = (): string =>
        coin({ kind: "performer", name: "Jane Doe", scope: "public" }, ADMIN).id;

    it("are edited with the tag, and returned with it", () => {
        const id = givenJane();

        const saved = updateTag(id, { aliases: ["Jane Smith"] }, ADMIN);

        expect(saved.aliases).toEqual(["Jane Smith"]);
        expect(reindexed).toEqual([]);
    });

    it("are the vocabulary's to curate, so only an administrator edits a library tag's", () => {
        const id = givenJane();

        expect(() => updateTag(id, { aliases: ["Jane Smith"] }, ANNA)).toThrow(AuthorizationError);
    });

    it("swap with the name when renaming onto one and keeping the old name", () => {
        const id = givenJane();
        updateTag(id, { aliases: ["Jane Smith"] }, ADMIN);

        const saved = updateTag(id, { name: "Jane Smith", keepOldNameAsAlias: true }, ADMIN);

        expect(saved.name).toBe("Jane Smith");
        expect(saved.aliases).toEqual(["Jane Doe"]);
    });

    it("do not keep the old name after a plain rename", () => {
        const id = givenJane();

        expect(updateTag(id, { name: "Jane Do" }, ADMIN).aliases).toEqual([]);
    });

    it("refuse a rename onto another tag's alias", () => {
        const id = givenJane();
        updateTag(id, { aliases: ["Jane Smith"] }, ADMIN);
        const other = coin({ kind: "performer", name: "J", scope: "public" }, ADMIN).id;

        expect(() => updateTag(other, { name: "jane smith" }, ADMIN)).toThrow(
            "already an alias of Jane Doe"
        );
    });

    it("refuse to be coined as a tag of their own", () => {
        const id = givenJane();
        updateTag(id, { aliases: ["Jane Smith"] }, ADMIN);

        expect(() => createTag({ kind: "performer", name: "Jane Smith" }, ANNA)).toThrow(
            ConflictError
        );
    });

    it("keep the folded name when a merge asks to", () => {
        const doe = givenJane();
        const smith = coin({ kind: "performer", name: "Jane Smith", scope: "public" }, ADMIN).id;

        mergeTags(smith, doe, ADMIN, true);

        expect(updateTag(doe, {}, ADMIN).aliases).toEqual(["Jane Smith"]);
    });

    it("fold a publish into the library tag that has the name as an alias", () => {
        const mine = coin({ kind: "tag", name: "Jane Smith", scope: "private" }, ANNA).id;
        // A performer cannot be private, so the library's alias here is on a plain tag.
        const library = coin({ kind: "tag", name: "Jane Doe", scope: "public" }, ADMIN).id;
        updateTag(library, { aliases: ["Jane Smith"] }, ADMIN);
        put("m1", { kind: "tag", names: ["Jane Smith"], scope: "private" }, ANNA);

        publishTag(mine, ANNA);

        expect(libraryTags("m1")).toEqual(["Jane Doe"]);
    });
});

describe("links", () => {
    const SITE = "https://example.test/jane";

    it("saves them with the tag, and leaves them alone when a save does not mention them", () => {
        const { id } = coin({ kind: "performer", name: "Jane", scope: "public" }, ADMIN);

        expect(updateTag(id, { links: [SITE] }, ADMIN).links).toEqual([SITE]);
        expect(updateTag(id, { name: "Janet" }, ADMIN).links).toEqual([SITE]);
        expect(updateTag(id, { links: [] }, ADMIN).links).toEqual([]);
    });

    it("are the vocabulary's to change, like aliases", () => {
        const { id } = coin({ kind: "performer", name: "Jane", scope: "public" }, ADMIN);

        expect(() => updateTag(id, { links: [SITE] }, ANNA)).toThrow(AuthorizationError);
        expect(updateTag(id, {}, ADMIN).links).toEqual([]);
    });
});

describe("moving a tag to another facet", () => {
    it("moves it, which is what the facet control always claimed to do", () => {
        const id = coin({ kind: "tag", name: "Jane Doe", scope: "public" }, ADMIN).id;
        put("m1", { kind: "tag", names: ["Jane Doe"], scope: "public" }, ANNA);
        reindexed = [];

        const saved = updateTag(id, { kind: "performer" }, ADMIN);

        expect(saved.kind).toBe("performer");
        // The search document files performers in their own column, so it has to be rebuilt.
        expect(reindexed).toEqual(["m1"]);
    });

    it("refuses when the destination already has a tag of that name", () => {
        coin({ kind: "performer", name: "Jane Doe", scope: "public" }, ADMIN);
        const id = coin({ kind: "tag", name: "jane doe", scope: "public" }, ADMIN).id;

        expect(() => updateTag(id, { kind: "performer" }, ADMIN)).toThrow(/cannot move there/);
        expect(tags.find((row) => row.id === id)?.kind).toBe("tag");
    });

    it("refuses when one of its aliases is taken in the destination", () => {
        const performer = coin({ kind: "performer", name: "J", scope: "public" }, ADMIN).id;
        updateTag(performer, { aliases: ["Jane Smith"] }, ADMIN);
        const id = coin({ kind: "tag", name: "Jane Doe", scope: "public" }, ADMIN).id;
        updateTag(id, { aliases: ["Jane Smith"] }, ADMIN);

        expect(() => updateTag(id, { kind: "performer" }, ADMIN)).toThrow("already an alias of J");
    });

    it("refuses to move a private tag out of the one facet that can be private", () => {
        const id = coin({ kind: "tag", name: "mine", scope: "private" }, ANNA).id;

        expect(() => updateTag(id, { kind: "performer" }, ANNA)).toThrow(ValidationError);
    });

    it("is a curator's change, like a rename", () => {
        const id = coin({ kind: "tag", name: "Jane Doe", scope: "public" }, ADMIN).id;

        expect(() => updateTag(id, { kind: "performer" }, ANNA)).toThrow(AuthorizationError);
    });
});

describe("browsing and a tag's page", () => {
    const browse = (auth: AuthContext) =>
        browseTags({ kind: "performer", sort: "count", page: 0, seed: 1 }, auth);

    it("leaves out of a strip the items this viewer cannot open", () => {
        put("m1", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        put("m2", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        visibleMedia = new Set(["m1"]);

        expect(browse(BEN).rows[0].strip.map((item) => item.id)).toEqual(["m1"]);
    });

    it("carries each tag's aliases, so a row can show its other names", () => {
        put("m1", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        updateTag(tags[0].id, { aliases: ["Pops"] }, ADMIN);

        expect(browse(BEN).rows[0].tag.aliases).toEqual(["Pops"]);
    });

    it("carries a tag's links to its page and its row, whose edit form saves them back", () => {
        put("m1", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        const { id } = tags[0];
        updateTag(id, { links: ["https://example.test/"] }, ADMIN);

        expect(browse(BEN).rows[0].tag.links).toEqual(["https://example.test/"]);
        expect(getTagProfile(id, 1, BEN).tag.links).toEqual(["https://example.test/"]);
    });

    it("shows a private tag's page to its owner and to nobody else", () => {
        put("m1", { kind: "tag", names: ["Mine"], scope: "private" }, ANNA);
        const id = tags[0].id;

        expect(getTagProfile(id, 1, ANNA).tag.name).toBe("Mine");
        expect(() => getTagProfile(id, 1, BEN)).toThrow(NotFoundError);
        expect(() => getTagProfile(id, 1, ADMIN)).toThrow(NotFoundError);
    });

    it("lets anybody favourite a tag they can see, for themselves alone", () => {
        put("m1", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        const id = tags[0].id;

        expect(setTagMarks(id, { favorite: true }, BEN)).toEqual({
            favorite: true,
            honored: false,
        });
        expect(getTagProfile(id, 1, BEN).favorite).toBe(true);
        expect(getTagProfile(id, 1, ANNA).favorite).toBe(false);
    });

    it("honors a performer for one person alone, and refuses any other kind", () => {
        put("m1", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ANNA);
        const [dad, beach] = tags.map((tag) => tag.id) as [string, string];

        expect(setTagMarks(dad, { honored: true }, BEN)).toEqual({ favorite: true, honored: true });
        expect(honoredTags(BEN).tags.map((tag) => tag.tagId)).toEqual([dad]);
        expect(honoredTags(ANNA).tags).toEqual([]);
        expect(() => setTagMarks(beach, { honored: true }, BEN)).toThrow(ValidationError);
    });

    it("stands one of the tag's items the viewer can see in for a missing picture", () => {
        put("m1", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        put("m2", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        visibleMedia = new Set(["m2"]);

        expect(getTagProfile(tags[0].id, 1, BEN).standIn?.id).toBe("m2");
    });

    it("asks every shelf of the tag's items of the page's kind, Recently added first", () => {
        put("m1", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);

        getTagProfile(tags[0].id, 1, BEN);

        expect(shelfQueries[0]).toEqual(expect.objectContaining({ sort: "addedAt" }));
        expect(shelfQueries[0]).not.toHaveProperty("watched");
        for (const query of shelfQueries) {
            expect(query).toEqual(expect.objectContaining({ kind: "video", tags: [tags[0].id] }));
        }
    });

    it("shows Recently added and three more, no sample with an item another shelf has", () => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ANNA);
        let next = 0;
        // Every question answers with one item every shelf shares, and one of its own.
        shelfAnswers = () => ["shared", `own${next++}`];

        const { shelves } = getTagProfile(tags[0].id, 1, BEN);
        const ids = shelves
            .filter((shelf) => !WHOLE_TRUTH_SHELVES.has(shelf.id))
            .flatMap((shelf) => shelf.items.map((item) => item.id));

        expect(shelves[0].id).toBe("recent");
        expect(shelves[0].items.map((item) => item.id)).toEqual(["shared", "own0"]);
        expect(shelves).toHaveLength(1 + TAG_SHELF_MIX);
        expect(new Set(ids).size).toBe(ids.length);
    });

    /** The first seed whose day's three include this shelf, for this tag. */
    const seedDrawing = (tagId: string, id: TagShelfId): number => {
        for (let seed = 1; seed < 500; seed++) {
            if (tagShelfDraw(tagId, seed, "video").slice(0, TAG_SHELF_MIX).includes(id)) {
                return seed;
            }
        }
        throw new Error(`no seed draws ${id}`);
    };

    it.each([
        ["topRated", (query: Partial<MediaQuery>) => query.minRating === 1],
        ["hearts", (query: Partial<MediaQuery>) => query.favorite === "yes"],
    ] as const)("shows all of %s, whatever Recently added has taken", (id, asks) => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ANNA);
        shelfAnswers = (query) => (asks(query) ? ["best", "second"] : ["best", "newest"]);

        const seed = seedDrawing(tags[0].id, id);
        const { shelves } = getTagProfile(tags[0].id, seed, BEN);

        expect(shelves[0].items.map((item) => item.id)).toEqual(["best", "newest"]);
        expect(shelves.find((shelf) => shelf.id === id)?.items.map((item) => item.id)).toEqual([
            "best",
            "second",
        ]);
    });

    it("asks again when the shelves above took more than a sample first allowed for", () => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ANNA);
        // Every question has the same long answer, so each shelf has to reach past the others.
        shelfAnswers = (query) => Array.from({ length: query.limit ?? 0 }, (_, i) => `m${i}`);

        for (let seed = 1; seed <= 20; seed++) {
            for (const shelf of getTagProfile(tags[0].id, seed, BEN).shelves) {
                if (shelf.id === "with") continue;
                expect(shelf.items).toHaveLength(tagShelfLength(shelf.id));
            }
        }
    });

    it("passes over a drawn shelf with nothing left on it", () => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ANNA);
        // The same single item for every question: Recently added takes it.
        shelfAnswers = () => ["only"];

        const { shelves } = getTagProfile(tags[0].id, 1, BEN);

        expect(shelves.filter((shelf) => shelf.id !== "with").map((shelf) => shelf.id)).toEqual([
            "recent",
        ]);
    });

    /**
     * "Appears with" is its own request (§20): the page must not wait on it, so the profile
     * must not so much as ask.
     */
    it("leaves what a tag is found with out of the profile", () => {
        put("m1", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        companionRows = [{ tagId: "x", name: "Mum", kind: "performer", shared: 1 }];

        const profile = getTagProfile(tags[0].id, 1, BEN);

        expect(profile).not.toHaveProperty("companions");
        expect(companionCalls).toBe(0);
    });

    it("answers a performer's companions, strips only for the first few and only what is visible", () => {
        put("m1", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        visibleMedia = new Set(["m1"]);
        companionRows = Array.from({ length: COMPANIONS_PER_KIND + 2 }, (_, index) => ({
            tagId: `c${index}`,
            name: `Companion ${index}`,
            kind: "performer",
            shared: 10 - index,
        }));
        sharedSamples = new Map(companionRows.map((row) => [row.tagId, ["m1", "m2"]]));

        const { facets } = getTagCompanions(tags[0].id, 1, BEN);
        const [people] = facets;

        expect(people.kind).toBe("performer");
        expect(people.mostShared.map((row) => row.tagId)).toEqual(
            companionRows.slice(0, COMPANIONS_PER_KIND).map((row) => row.tagId)
        );
        // m2 is in a library this viewer cannot open, so it never reaches a strip.
        expect(people.mostShared[0].strip.map((item) => item.id)).toEqual(["m1"]);
        expect(people.mostShared[0].total).toBeNull();
        // Nobody is "mostly" anything on a performer's own page.
        expect(people.mostOf).toEqual([]);
    });

    it("answers a keyword's companions too, and a private tag's for its owner", () => {
        put("m1", { kind: "tag", names: ["Beach"], scope: "public" }, ANNA);
        put("m1", { kind: "tag", names: ["Me"], scope: "private" }, ANNA);
        companionRows = [{ tagId: "x", name: "Mum", kind: "performer", shared: 1 }];

        expect(
            getTagCompanions(tags[1].id, 1, ANNA).facets[0].mostShared.map((row) => row.tagId)
        ).toEqual(["x"]);
        expect(
            getTagCompanions(tags[0].id, 1, BEN).facets[0].mostShared.map((row) => row.tagId)
        ).toEqual(["x"]);
    });

    it("strips a performer's keywords but never their sources", () => {
        put("m1", { kind: "performer", names: ["Dad"], scope: "public" }, ANNA);
        visibleMedia = new Set(["m1"]);
        companionRows = [
            { tagId: "s1", name: "Studio", kind: "source", shared: 9 },
            { tagId: "k1", name: "outdoor", kind: "tag", shared: 5 },
        ];
        sharedSamples = new Map(companionRows.map((row) => [row.tagId, ["m1"]]));

        const facets = new Map(
            getTagCompanions(tags[0].id, 1, BEN).facets.map((facet) => [facet.kind, facet])
        );

        expect(facets.get("source")?.mostShared[0].strip).toEqual([]);
        expect(facets.get("tag")?.mostShared[0].strip.map((item) => item.id)).toEqual(["m1"]);
    });

    it("ranks a keyword's people and sources by how many items, one being enough", () => {
        put("m1", { kind: "tag", names: ["outdoor"], scope: "public" }, ANNA);
        companionRows = [
            { tagId: "p1", name: "Busy", kind: "performer", shared: 40 },
            { tagId: "p2", name: "Keen", kind: "performer", shared: 10 },
            { tagId: "p3", name: "Once", kind: "performer", shared: 1 },
            { tagId: "s1", name: "Studio", kind: "source", shared: 5 },
            // Keywords are never ranked by share.
            { tagId: "k1", name: "sunny", kind: "tag", shared: 8 },
        ];
        companionTotals = new Map([
            ["p1", 900],
            ["p2", 12],
            ["p3", 1],
            ["s1", 6],
            ["k1", 8],
        ]);

        const facets = new Map(
            getTagCompanions(tags[0].id, 1, BEN).facets.map((facet) => [facet.kind, facet])
        );

        expect(facets.get("performer")?.mostShared.map((row) => [row.tagId, row.total])).toEqual([
            ["p1", 900],
            ["p2", 12],
            ["p3", 1],
        ]);
        expect(facets.get("source")?.mostShared.map((row) => row.total)).toEqual([6]);
        expect(facets.get("performer")?.mostOf).toEqual([]);
        expect(facets.get("tag")?.mostShared[0].total).toBeNull();
        // Keywords on a keyword's page are names, not strips.
        expect(facets.get("tag")?.mostShared[0].strip).toEqual([]);
    });

    /** The second request must not confirm what the first one denies. */
    it("keeps somebody else's private tag not found on the companions request too", () => {
        put("m1", { kind: "tag", names: ["Me"], scope: "private" }, ANNA);

        expect(() => getTagCompanions(tags[0].id, 1, BEN)).toThrow(NotFoundError);
        expect(() => getTagCompanions("missing", 1, BEN)).toThrow(NotFoundError);
    });

    /** Favouriting must not become a way to confirm somebody else's private tag exists. */
    it("refuses a favourite on somebody else's private tag as not found", () => {
        put("m1", { kind: "tag", names: ["Mine"], scope: "private" }, ANNA);
        const id = tags[0].id;

        expect(() => setTagMarks(id, { favorite: true }, BEN)).toThrow(NotFoundError);
        expect(() => setTagMarks(id, { favorite: true }, ADMIN)).toThrow(NotFoundError);
        expect(favorites.size).toBe(0);
    });

    it("browses only the caller's own private vocabulary", () => {
        put("m1", { kind: "tag", names: ["Mine"], scope: "private" }, ANNA);

        expect(browseTags({ kind: "tag", sort: "count", page: 0, seed: 1 }, BEN).rows).toEqual([]);
    });
});

/**
 * One vocabulary per room (§21 "One vocabulary per room"): the same name in two rooms is two
 * tags, and from one room the other's tags do not exist.
 */
describe("rooms", () => {
    const ADMIN_HOME = { ...ADMIN, domain: "family" } as unknown as AuthContext;

    it("coins the same name in two rooms as two tags", () => {
        const cellar = coin({ kind: "performer", name: "Jane", scope: "public" }, ADMIN);
        const parlour = coin({ kind: "performer", name: "Jane", scope: "public" }, ADMIN_HOME);

        expect(parlour.id).not.toBe(cellar.id);
        expect(tags.map((row) => row.domain).sort()).toEqual(["cellar", "family"]);
    });

    it("resolves a typed name in the request's room only", () => {
        put("m1", { kind: "performer", names: ["Jane"], scope: "public" }, ANNA);
        put("m2", { kind: "performer", names: ["Jane"], scope: "public" }, ANNA_HOME);

        expect(new Set(assignments.map((row) => row.tagId)).size).toBe(2);
    });

    it("lists each room's names apart", () => {
        coin({ kind: "genre", name: "Holidays", scope: "public" }, ADMIN_HOME);
        coin({ kind: "genre", name: "Noir", scope: "public" }, ADMIN);

        expect(listTags("genre", ANNA).map((tag) => tag.name)).toEqual(["Noir"]);
        expect(listTags("genre", ANNA_HOME).map((tag) => tag.name)).toEqual(["Holidays"]);
        expect(
            listVocabulary({ scope: "public", limit: 50, offset: 0 }, ANNA_HOME).tags.map(
                (tag) => tag.name
            )
        ).toEqual(["Holidays"]);
    });

    it("does not find another room's tag by id, whatever is asked of it", () => {
        const id = coin({ kind: "performer", name: "Jane", scope: "public" }, ADMIN).id;

        expect(() => updateTag(id, { name: "Janet" }, ADMIN_HOME)).toThrow(NotFoundError);
        expect(() => deleteTag(id, ADMIN_HOME)).toThrow(NotFoundError);
        expect(() => setTagMarks(id, { favorite: true }, ANNA_HOME)).toThrow(NotFoundError);
        expect(() => getTagProfile(id, 1, ANNA_HOME)).toThrow(NotFoundError);
        expect(tags[0].name).toBe("Jane");
    });

    it("refuses to merge across rooms, as not found", () => {
        const cellar = coin({ kind: "performer", name: "Jane", scope: "public" }, ADMIN).id;
        const parlour = coin({ kind: "performer", name: "Jane D", scope: "public" }, ADMIN_HOME).id;

        expect(() => mergeTags(parlour, cellar, ADMIN_HOME)).toThrow(NotFoundError);
        expect(tags).toHaveLength(2);
    });

    it("refuses a vocabulary read that does not say which room it is for", () => {
        const nowhere = { ...ANNA, domain: null } as unknown as AuthContext;

        expect(() => listTags("genre", nowhere)).toThrow(ValidationError);
        expect(() =>
            createTag({ kind: "genre", name: "Noir" }, {
                ...ADMIN,
                domain: null,
            } as unknown as AuthContext)
        ).toThrow(ValidationError);
    });
});
