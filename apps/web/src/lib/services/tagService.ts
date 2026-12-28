import {
    AuthorizationError,
    canHonor,
    type HonoredTagsResponse,
    type UserTagMarks,
    type UserTagPatch,
    PRIVATE_FACET_MESSAGE,
    allowsPrivate,
    isMysteryLabel,
    arrangeTagShelves,
    COMPANION_SHARE_MIN,
    COMPANION_SHARE_POOL,
    COMPANION_STRIPS,
    companionPlan,
    ROW_ITEM_KEYWORDS,
    type RowKeyword,
    ConflictError,
    describedKinds,
    DESCRIBED_TAGS_SHOWN,
    isDescribedKind,
    NotFoundError,
    ValidationError,
    FACET_EXPANDED_LIMIT,
    isKnownFacet,
    mediaQuerySchema,
    type LibraryTab,
    normalizeName,
    SELECTION_TAG_LIMIT,
    SHELF_TILES,
    orderTagMatches,
    rowidShuffleParams,
    TAG_BROWSE_PAGE_SIZE,
    TAG_SHELF_MIX,
    TAG_STRIP_LENGTH,
    tagKinds,
    tagShelfClaims,
    tagShelfDraw,
    tagShelfLength,
    tagShelfQuery,
    WHOLE_TRUTH_SHELVES,
    tagProfileKind,
    TAG_PEEK_STRIP,
    type ApplyTagsInput,
    type CarriedKeyword,
    type CreateTagInput,
    type DescribedTags,
    type Facet,
    type MediaListItem,
    type MediaQuery,
    type MediaTag,
    type ReferencedTag,
    type SelectionTagsResponse,
    type TagSelectionItems,
    type TagSelectionResult,
    type Tag,
    type TagBrowseQuery,
    type TagBrowseResponse,
    type TagChangeResult,
    type TagMovePreview,
    type CompanionFacet,
    type TagCompanion,
    type TagCompanionsResponse,
    type TagNamesResponse,
    type TagPeek,
    type TagSearchAllResponse,
    type RoomRatings,
    type TagRatings,
    type TagProfile,
    type TagScope,
    type TagShelf,
    type TagShelfId,
    type TagSearchResponse,
    type UpdateTagInput,
    type VocabularyQuery,
    type VocabularyResponse,
} from "@private-stock/core";
import {
    changeLogRepo,
    db,
    jobRepo,
    mediaRepo,
    read,
    runNow,
    runOffThread,
    searchRepo,
    tagKeywordRepo,
    tagLinkRepo,
    tagRepo,
    userTagRepo,
    type FacetValueRow,
    type ReadPlan,
} from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { buildFacets } from "../facets";
import { createTtlCache } from "../ttlCache";
import { listMediaReads, listPage } from "./mediaService";
import { notThem } from "./notThem";
import { tagsChangedOn, vocabularyChanged } from "./ocrMatchHooks";
import { inRoom, roomOf } from "./room";
import {
    picturesReads,
    shownPicturesFor,
    shownPicturesReads,
    withPicturesReads,
} from "./tagPictureService";
import { tagsForNames, tagsNamed } from "./typedTags";

/**
 * Tag reads and writes, with the authorization (§5b, §6).
 *
 * **Two separate systems, not one with a flag.** Public tags are the library's: everybody
 * sees them and anybody may set or remove one. Private tags are one person's, invisible to
 * everyone else including an administrator. Which one a write addresses is the tag's own, found
 * by name (`typedTags`), never the caller's role.
 *
 * This replaced a split on *who you are*: an administrator's tagging was the library's and
 * everybody else's was silently private. That made a second household member unable to
 * contribute to the shared vocabulary at all, and an administrator unable to keep a note to
 * themselves — neither of which anybody chose, both of which fell out of one expression.
 *
 * **Two systems, one box** (§6 "One keyword box"). A typed name is the writer's own tag, else the
 * library's, else a new private one; every list is of both, each row saying which it is. What
 * stays apart is the assignment: a library tag is only ever applied for everybody and a private
 * one for its owner, so a chip has one meaning and a library tag's count is the same for all.
 *
 * Renaming, merging and deleting stay with whoever owns the vocabulary: `admin` for the
 * public one, the owner for their own. Those are retroactive — every item carrying the tag
 * now says something different, and nobody who applied it is consulted.
 */

const requireAdmin = (auth: AuthContext, action: string): void => {
    if (!auth.scopes.includes("admin")) {
        throw new AuthorizationError(`Only an administrator can ${action}`);
    }
};

/**
 * Whether this viewer can see this tag at all.
 *
 * **Administrators included.** `admin` manages the library, not other people's collections
 * (§6) — the same line playlists and saved filters draw, where sharing grants reading and
 * never writing even to an administrator. A private tag is stronger still: nobody but its
 * owner can read it either.
 *
 * Reported as not-found rather than forbidden, like everything else that turns on access.
 * Forbidden would confirm the tag exists, which is half of what was being kept private.
 *
 * **And in the request's room** (§21). A tag of another room is not-found for the same reason:
 * from the Parlour the Cellar's vocabulary does not exist, and a tag page, a rename or a merge
 * reached by id must not say otherwise.
 */
/** A library tag, or the viewer's own, in the request's room. Insights asks it too. */
export const visibleTo = (
    tag: { ownerId: string | null; domain: string },
    auth: AuthContext
): boolean => (tag.ownerId === null || tag.ownerId === auth.userId) && inRoom(tag, auth);

/**
 * The vocabulary a list reads: everything this viewer can see, or the one system it was filtered
 * to. "Private" is only ever the caller's own, since the id comes from nowhere but `auth`.
 *
 * A facet that cannot be private is the library's alone, asked for as such, so its statements
 * keep the plans they had.
 */
const vocabularyOf = (
    auth: AuthContext,
    kind?: string,
    scope?: TagScope
): tagRepo.TagVocabulary => {
    if (scope !== undefined) return scope === "public" ? null : auth.userId;

    return kind !== undefined && !allowsPrivate(kind) ? null : { viewer: auth.userId };
};

/**
 * Guards a rename, merge or delete. Call *after* `visibleTo`.
 *
 * Only the library case needs a check. A private tag that got past `visibleTo` belongs to
 * the person asking, because that is the only way it could have: nobody else can see one,
 * administrators included. So there is no "only its owner" branch here -- it would be
 * unreachable, and an unreachable guard reads as a rule that exists when it does not.
 */
const requireCurator = (tag: { ownerId: string | null }, auth: AuthContext, action: string) => {
    if (tag.ownerId === null) {
        requireAdmin(auth, `${action} a library tag`);
    }
};

/**
 * Confirms the user can see this item before letting them tag it.
 *
 * Reusing the library's own visibility check rather than writing a second one: tagging is a
 * write, and a write to an item the user cannot read would let them confirm it exists and
 * attach data to it. `findDetail` returning nothing is indistinguishable from not existing,
 * which is exactly the answer to give.
 */
const assertVisible = (mediaId: string, auth: AuthContext): void => {
    if (!mediaRepo.findDetail(mediaId, auth.userId, auth.accessibleRootIds)) {
        throw new NotFoundError("Media not found");
    }
};

const toTag = (row: tagRepo.TagWithCountRow | tagRepo.TagNamesRow | tagRepo.TagRow): Tag => ({
    id: row.id,
    kind: row.kind,
    name: row.name,
    nameNorm: row.nameNorm,
    colorKey: row.colorKey,
    description: row.description,
    private: row.ownerId !== null,
    unnamed: row.unnamed === 1,
    ...("aliases" in row ? { aliases: row.aliases } : {}),
    ...("mediaCount" in row ? { mediaCount: row.mediaCount, createdBy: row.createdBy } : {}),
});

/**
 * One tag as a write returns it, aliases and links included.
 *
 * With them because the screen that just saved them renders what comes back, and a
 * response without them would read as the save having dropped them.
 */
export const readTag = (tagId: string): Tag => {
    // Only ever called with a tag the caller has just checked, or just made, in its room.
    const row = tagRepo.findById(tagId);

    if (!row) {
        throw new NotFoundError("Tag not found");
    }

    return {
        ...toTag(row),
        aliases: tagRepo.aliasesByTag([tagId]).get(tagId) ?? [],
        links: tagLinkRepo.linksByTag([tagId]).get(tagId) ?? [],
    };
};

/**
 * One assignment, as the API describes it.
 *
 * `private` collapses the repo's `1 | null` -- the shape partial indexes and NULL-as-false
 * force on the database (§4) -- into the boolean the client actually wants.
 */
const toMediaTag = (row: tagRepo.MediaTagRow): MediaTag => ({
    tagId: row.tagId,
    kind: row.kind,
    name: row.name,
    colorKey: row.colorKey,
    addedBy: row.addedBy,
    source: row.source,
    confidence: row.confidence,
    position: row.position,
    private: row.private === 1,
    unnamed: row.unnamed === 1,
});

/**
 * An item's tags, each with its picture: the item page draws a tag that has one as a picture
 * rather than a chip (§6 "A tag's picture").
 */
export const toMediaTags = (rows: tagRepo.MediaTagRow[], auth: AuthContext): MediaTag[] => {
    const pictures = shownPicturesFor(
        rows.map((row) => row.tagId),
        auth
    );

    return rows.map((row) => ({ ...toMediaTag(row), picture: pictures.get(row.tagId) ?? null }));
};

/** One facet's vocabulary, the library's and the viewer's own, for the box that writes into it. */
function* listTagsReads(kind: string, auth: AuthContext, limit?: number): ReadPlan<Tag[]> {
    return (yield* read("listTagsByKind", roomOf(auth), kind, vocabularyOf(auth, kind), limit)).map(
        toTag
    );
}

export const listTags = (kind: string, auth: AuthContext, limit?: number): Tag[] =>
    runNow(listTagsReads(kind, auth, limit));

/**
 * `listTags` on a reader thread, for the route (§20 "Reads off the thread"). It counts every
 * tag's items in the facet -- 657 performers -- and is asked each time a tag box opens.
 */
export const listTagsOffThread = (...args: Parameters<typeof listTagsReads>): Promise<Tag[]> =>
    runOffThread(listTagsReads(...args));

/**
 * How many names the server considers before ordering them. The match set for anything typed
 * is small; this only bounds a one-letter search in a vocabulary of thousands.
 */
const SEARCH_CANDIDATES = 2_000;

/**
 * The names in a facet matching what somebody typed, best match first (§5b "One rule for
 * names"): the whole vocabulary searched by the server's rule, then ordered by how well each name
 * or alias matches, and then alphabetically. Nothing but the text decides: how much a tag is used
 * says nothing about whether it is the one typed. The viewer's own and the library's tag of one
 * name are both here; a box that takes a name shows one (`lib/typedNames`).
 */
function* searchTagsReads(
    kind: string,
    typed: string,
    auth: AuthContext,
    limit: number
): ReadPlan<TagSearchResponse> {
    const { rows, near, alike } = yield* read(
        "searchTagsByKind",
        roomOf(auth),
        kind,
        vocabularyOf(auth, kind),
        typed,
        SEARCH_CANDIDATES
    );
    const tags = rows.map(toTag);
    /** One person by another spelling, said before a second tag is coined (§5f "Names alike"). */
    const lookalikes = yield* withPicturesReads(alike.slice(0, limit).map(toTag), auth);

    if (near) {
        // Close spellings: nothing matched as typed, so there is no better match to order by.
        return {
            tags: yield* withPicturesReads(tags.slice(0, limit), auth),
            near,
            alike: lookalikes,
        };
    }

    // Two tags may share a name, one in each system: ordered as one, then both offered.
    const byName = new Map<string, Tag[]>();
    const aliases = new Map<string, string[]>();

    for (const tag of tags) {
        byName.set(tag.name, [...(byName.get(tag.name) ?? []), tag]);
        aliases.set(tag.name, [...(aliases.get(tag.name) ?? []), ...(tag.aliases ?? [])]);
    }

    const ordered = orderTagMatches([...byName.keys()], aliases, typed);

    return {
        tags: yield* withPicturesReads(
            ordered.flatMap((name) => byName.get(name) ?? []).slice(0, limit),
            auth
        ),
        near,
        alike: lookalikes,
    };
}

export const searchTags = (...args: Parameters<typeof searchTagsReads>): TagSearchResponse =>
    runNow(searchTagsReads(...args));

/**
 * `searchTags` on a reader thread, for the route: asked on every keystroke in a tag box, so it
 * is given up when its client has gone (`signal`) rather than queued behind the next one.
 */
export const searchTagsOffThread = (
    args: Parameters<typeof searchTagsReads>,
    signal?: AbortSignal
): Promise<TagSearchResponse> => runOffThread(searchTagsReads(...args), signal);

/**
 * What was typed, searched in every box the item page draws, in its order (§14 "Hotkeys", `e`):
 * each box's answer, as that box would give it, in one trip to a reader rather than one request per box.
 */
function* searchAllTagsReads(
    typed: string,
    auth: AuthContext,
    limit: number
): ReadPlan<TagSearchAllResponse> {
    const groups: TagSearchAllResponse["groups"] = [];

    for (const kind of tagKinds) {
        groups.push({ kind, ...(yield* searchTagsReads(kind, typed, auth, limit)) });
    }

    return { groups };
}

/** `searchAllTags` on a reader thread, given up when its client has gone, as one box's is. */
export const searchAllTagsOffThread = (
    args: Parameters<typeof searchAllTagsReads>,
    signal?: AbortSignal
): Promise<TagSearchAllResponse> => runOffThread(searchAllTagsReads(...args), signal);

/**
 * Facets that exist, in display order.
 *
 * Known facets come first in `tagKinds` order, because that ordering is editorial — performer
 * before source before keyword is how the filter panel reads best. Anything else a
 * scraper invented follows, alphabetically, rather than being hidden: an unknown facet is
 * unstyled, not unsupported.
 */
export const listFacetKinds = (auth: AuthContext): string[] => {
    const present = new Set(tagRepo.listKinds(roomOf(auth), auth.userId).map((row) => row.kind));

    const known = tagKinds.filter((kind) => present.has(kind));
    const unknown = [...present].filter((kind) => !isKnownFacet(kind)).sort();

    return [...known, ...unknown];
};

/**
 * Every tag a ticked selection carries, in both systems, with how much of it carries each.
 *
 * What the untag dialogue is built on, and the reason untagging stopped being a spelling
 * test. Nothing else could answer it: `getFacets` counts a `MediaQuery` and this is a list of
 * ids, while the grid's tiles hold a truncated two names and a `+3` (§14b).
 *
 * Both systems at once, deliberately. The scope of each tag is reported rather than chosen, so
 * the screen needs no scope control -- and with none there is nothing to set wrongly before
 * removing something from everybody (§6).
 *
 * An id the viewer cannot see is simply absent. A read has no per-item failure list to put it
 * in, and naming it would say an id is real in a library they were not granted.
 */
export const listSelectionTags = (mediaIds: string[], auth: AuthContext): SelectionTagsResponse => {
    const visible = mediaRepo
        .listByIds(mediaIds, auth.userId, auth.accessibleRootIds)
        .map((row) => row.id);

    // One over the limit, so "is there more" is answered by the same query that fetched the
    // page rather than by a second count.
    const rows = tagRepo.listForSelection(visible, auth.userId, SELECTION_TAG_LIMIT + 1);

    return {
        tags: rows.slice(0, SELECTION_TAG_LIMIT).map((row) => ({
            tagId: row.tagId,
            kind: row.kind,
            name: row.name,
            colorKey: row.colorKey,
            scope: row.private === 1 ? "private" : "public",
            count: row.count,
        })),
        selected: visible.length,
        truncated: rows.length > SELECTION_TAG_LIMIT,
    };
};

export const getMediaTags = (mediaId: string, auth: AuthContext): MediaTag[] => {
    assertVisible(mediaId, auth);

    return toMediaTags(tagRepo.listForMedia(mediaId, auth.userId), auth);
};

/**
 * Applies a facet's tags to one item.
 *
 * Names are resolved to tags here rather than by the client, in the same transaction as the
 * assignment. Two people adding the same new performer at once would otherwise each create
 * one, and the unique index would turn the second into an error on an action that should
 * simply have worked.
 */
export const applyTags = (
    mediaId: string,
    input: ApplyTagsInput,
    auth: AuthContext
): MediaTag[] => {
    assertVisible(mediaId, auth);

    /** What this save took off the item, for the OCR rules (`tagsChangedOn`). */
    const takenOff: string[] = [];

    const tags = db.transaction((): MediaTag[] => {
        const { tags: typed, coined } =
            input.mode === "remove"
                ? { tags: [], coined: false }
                : tagsForNames(input.kind, input.names, auth);
        const systems = allowsPrivate(input.kind) ? [null, auth.userId] : [null];

        /**
         * The whole of what this viewer sees of the facet. `replaceFacet` deletes within one
         * system at a time, so nobody else's private tags on the item are ever touched.
         */
        if (input.mode === "replace") {
            const removed = systems.flatMap((ownerId) =>
                tagRepo.replaceFacet(
                    mediaId,
                    input.kind,
                    typed.filter((tag) => tag.ownerId === ownerId).map((tag) => tag.id),
                    { userId: ownerId, createdById: auth.userId, source: "user" }
                )
            );

            takenOff.push(...removed);

            // Whoever left the facet was taken off on purpose.
            if (input.notThem !== false) {
                for (const tagId of removed) notThem([mediaId], tagId, auth.userId);
            }
        } else if (input.mode === "remove") {
            /**
             * Every source of the assignment goes, not only `user` -- somebody taking a
             * suggestion off is rejecting it, and `replace`, which leaves other sources alone,
             * used to put a removed suggestion straight back on the chip.
             */
            for (const candidates of tagsNamed(input.kind, input, auth)) {
                const gone = candidates.find(
                    (tag) => tagRepo.unassign(mediaId, tag.id, tag.ownerId) > 0
                );

                if (gone) {
                    takenOff.push(gone.id);

                    if (input.notThem !== false) notThem([mediaId], gone.id, auth.userId);
                }
            }
        } else {
            // After the last of either system's: the two are one row of chips.
            const first = Math.max(
                ...systems.map((ownerId) => tagRepo.nextPosition(mediaId, input.kind, ownerId))
            );

            typed.forEach((tag, index) => {
                tagRepo.assign({
                    mediaId,
                    tagId: tag.id,
                    userId: tag.ownerId,
                    createdById: auth.userId,
                    source: "user",
                    position: first + index,
                });
            });
        }

        // In the same transaction as the change it describes (§13b) — a change that commits
        // without its notification leaves every open grid silently stale, and there is no
        // later moment at which that can be detected.
        changeLogRepo.record({
            entity: "media",
            entityId: mediaId,
            op: "update",
            detail: `tags:${input.kind}`,
        });

        // Inside, so the request is one transaction that landed or did not: outside, a busy
        // database could refuse the reindex after the tags had committed, and a save that
        // worked would answer as a failure. The route retries the whole thing on busy (§20).
        searchRepo.requestReindex([mediaId]);

        // A name coined here is a new performer or source for OCR text to name (§5d).
        if (coined) {
            vocabularyChanged(input.kind, allowsPrivate(input.kind) ? auth.userId : null);
        }

        return toMediaTags(tagRepo.listForMedia(mediaId, auth.userId), auth);
    })();

    // After the commit: the OCR queue's recount reads outside the write lock (§5d "Counts"). Every
    // pair of the item's strings rather than the tags named, because a replace does not say which
    // tags it moved; one item's strings are a few pairs. Only what it took off is declined.
    // Only performers and sources are matched, and those are always the library's.
    tagsChangedOn([mediaId], input.kind, null, null, takenOff);

    // A performer new to an item may be one with no picture yet: the pass gives them one, a
    // stand-in at least, so they are a card like every other (§6 "A tag's picture").
    if (input.kind === "performer" && input.mode !== "remove") {
        jobRepo.enqueueKind("tagPictures", 200, 120);
    }

    return tags;
};

/**
 * Coins a tag.
 *
 * Into whichever vocabulary the request names. The clash check is against that one only,
 * not both: somebody's private "beach" must not stop the library's being coined, and the
 * library's must not stop somebody keeping a private one of the same name — which is the
 * point of the two partial uniques rather than one.
 */
export const createTag = (input: CreateTagInput, auth: AuthContext): Tag => {
    const owner = allowsPrivate(input.kind) ? auth.userId : null;
    const existing = tagRepo.resolveForViewer(roomOf(auth), input.kind, input.name, auth.userId);

    if (existing) {
        // A 409 rather than silently returning the existing tag: the caller asked to create
        // something, and quietly handing back a different tag with a different name is how a
        // typo becomes permanent. An alias is named as one, because "already exists" about a
        // name nobody can see in the list is a riddle.
        throw new ConflictError(
            existing.via === "alias"
                ? tagRepo.nameTakenMessage(existing, input.name)
                : `A ${input.kind} tag named "${existing.tag.name}" already exists`
        );
    }

    const id = tagRepo.ensureTag(
        roomOf(auth),
        input.kind,
        input.name,
        owner,
        auth.userId,
        input.colorKey ?? null
    );

    if (input.description) {
        tagRepo.updateTag(id, { description: input.description });
    }

    vocabularyChanged(input.kind, owner);

    return readTag(id);
};

/**
 * Renames or restyles a tag, and edits its aliases.
 *
 * Whoever owns the vocabulary, because a rename is retroactive: every item carrying the tag
 * now says something different, and nobody who applied it is consulted. Aliases are the same
 * kind of change -- one alters what a typed name resolves to, for everybody who types it.
 *
 * **Renaming onto one of the tag's own aliases is a swap, not a clash.** The alias becomes the
 * name, and with `keepOldNameAsAlias` the old name takes its place among the aliases: the
 * performer who married is filed under the new name and still found under the old one. No
 * separate "make primary" action, because this is that action.
 */
export const updateTag = (tagId: string, input: UpdateTagInput, auth: AuthContext): Tag => {
    const existing = tagRepo.findById(tagId);

    if (!existing || !visibleTo(existing, auth)) {
        throw new NotFoundError("Tag not found");
    }

    requireCurator(existing, auth, input.name ? "rename" : "edit");

    const kind = input.kind ?? existing.kind;
    const moved = kind !== existing.kind;

    /**
     * Only `tag` can be private (§6), so a private tag has nowhere to move to. Checked here as
     * well as in the repo for the message, as `unpublishTag` does.
     */
    if (moved && existing.ownerId !== null && !allowsPrivate(kind)) {
        throw new ValidationError(PRIVATE_FACET_MESSAGE);
    }

    if (input.unnamed && (kind !== "performer" || existing.ownerId !== null)) {
        throw new ValidationError("Only a library performer can be without a name");
    }

    // Naming a mystery performer (§6) needs a name: the label they had is not one.
    const wasUnnamed = existing.unnamed === 1;

    if (wasUnnamed && input.unnamed === false && isMysteryLabel(input.name ?? existing.name)) {
        throw new ValidationError("Type their real name to name them");
    }

    /**
     * Within the destination vocabulary: the library's "beach" and somebody's private one are
     * not a clash, which is exactly what the two partial uniques say. Renaming onto another
     * tag's name is a merge, and merging silently would destroy one of the two tags without
     * saying so -- refuse, and let the caller ask for the merge explicitly.
     *
     * A facet move is checked the same way, against the facet it is moving to, even with the
     * name unchanged: a performer "Jane Doe" filed as a plain tag cannot join the performers
     * while one of them is already called that.
     */
    if (input.name || moved) {
        const name = input.name ?? existing.name;
        const clash = tagRepo.resolveName(existing.domain, kind, name, existing.ownerId);

        if (clash && clash.tag.id !== tagId) {
            throw new ConflictError(
                moved && clash.via === "name"
                    ? // Not "merge instead": a merge needs both in one facet, which is the
                      // very thing that cannot happen yet.
                      `A ${kind} tag named "${clash.tag.name}" already exists, so this one cannot move there — rename one of them first`
                    : tagRepo.nameTakenMessage(clash, name)
            );
        }
    }

    const renamed = input.name !== undefined && normalizeName(input.name) !== existing.nameNorm;
    // Read before the write: the row is about to say the new name.
    const oldName = existing.name;

    db.transaction(() => {
        tagRepo.updateTag(tagId, {
            name: input.name,
            kind: moved ? kind : undefined,
            colorKey: input.colorKey,
            description: input.description,
            unnamed: input.unnamed,
        });

        /**
         * A move re-checks the aliases too, and this is where: `setAliases` reads the tag's kind
         * afresh, so after the update above it tests every alias against the destination facet.
         * One taken there throws, and the transaction takes the move back with it -- the tag
         * never sits in a facet where one of its names means something else.
         */
        if (input.aliases !== undefined || renamed || moved) {
            const aliases = input.aliases ?? tagRepo.aliasesByTag([tagId]).get(tagId) ?? [];

            // `setAliases` drops an alias equal to the new name, which completes the swap.
            tagRepo.setAliases(
                tagId,
                renamed && input.keepOldNameAsAlias && !wasUnnamed
                    ? [...aliases, oldName]
                    : aliases,
                auth.userId
            );
        }

        if (input.links !== undefined) {
            tagLinkRepo.setLinks(tagId, input.links);
        }
    })();

    searchRepo.requestReindex(tagRepo.mediaIdsWithTag(tagId));

    // Both facets: a performer filed as a plain tag stops being a name OCR text can match.
    // And a performer named, or found to have only a label, starts or stops being one.
    const marked = input.unnamed !== undefined && input.unnamed !== wasUnnamed;

    if (renamed || moved || marked || input.aliases !== undefined) {
        vocabularyChanged(existing.kind, existing.ownerId);
        vocabularyChanged(kind, existing.ownerId);
    }

    return readTag(tagId);
};

export const deleteTag = (tagId: string, auth: AuthContext): TagChangeResult => ({
    affected: deleteTags([tagId], auth).affected,
});

/**
 * Deletes several at once (§6 "Tidying the vocabulary"). All or none: every one is checked before
 * the first goes, so a selection holding one the caller may not touch changes nothing.
 */
export const deleteTags = (tagIds: string[], auth: AuthContext): TagSelectionResult => {
    const rows = [...new Set(tagIds)].map((tagId) => {
        const existing = tagRepo.findById(tagId);

        if (!existing || !visibleTo(existing, auth)) {
            throw new NotFoundError("Tag not found");
        }

        requireCurator(existing, auth, "delete");

        return existing;
    });

    const affected = db.transaction(() => {
        // Collected before the delete: afterwards there is nothing left to say which items need
        // their search document rebuilt, and nothing to report to the person who asked.
        const carried = new Set(rows.flatMap((row) => tagRepo.mediaIdsWithTag(row.id)));

        for (const row of rows) tagRepo.removeTag(row.id);

        return [...carried];
    })();

    searchRepo.requestReindex(affected);
    // A name leaving the vocabulary can let a shorter one count where it was: "Anna" inside text
    // that said "Anna Smith" (§5b "One rule for names").
    vocabulariesChanged(rows);

    return { tags: rows.length, affected: affected.length };
};

/** `vocabularyChanged`, once for each facet and owner among some tags. */
const vocabulariesChanged = (rows: { kind: string; ownerId: string | null }[]): void => {
    const changed = new Map(rows.map((row) => [`${row.kind}:${row.ownerId ?? ""}`, row]));

    for (const { kind, ownerId } of changed.values()) vocabularyChanged(kind, ownerId);
};

/** How many items carry any of a selection: only of tags the caller can see. */
export const countSelectionItems = (tagIds: string[], auth: AuthContext): TagSelectionItems => ({
    items: tagRepo.countItemsWithTags(
        tagIds.filter((tagId) => {
            const row = tagRepo.findById(tagId);

            return row !== null && row !== undefined && visibleTo(row, auth);
        })
    ),
});

/**
 * Folds one tag into another (§6).
 *
 * `keepAlias` keeps the folded tag's name as an alias of the survivor (§5b "Aliases"), and its
 * own aliases come along regardless -- a merge that forgot every name the source answered to
 * would invite each of them back as a fresh duplicate. A mystery performer's label is never kept,
 * and never outlives a name: whichever way round, the real one stays (§6).
 */
export const mergeTags = (
    sourceTagId: string,
    targetTagId: string,
    auth: AuthContext,
    keepAlias = true
): TagChangeResult => {
    const source = tagRepo.findById(sourceTagId);
    const target = tagRepo.findById(targetTagId);

    if (!source || !target || !visibleTo(source, auth) || !visibleTo(target, auth)) {
        throw new NotFoundError("Tag not found");
    }

    requireCurator(source, auth, "merge");
    requireCurator(target, auth, "merge");

    if (source.ownerId !== target.ownerId) {
        /**
         * Merging across vocabularies is two different operations wearing one name.
         *
         * Folding a private tag into the library's publishes every item somebody had kept
         * to themselves; folding the library's into a private one takes a shared name away
         * from everybody else. Neither is a spelling correction, and neither is what the
         * person clicking "merge" is asking for.
         */
        throw new ValidationError(
            "A private tag and a library tag cannot be merged into one another"
        );
    }

    if (source.kind !== target.kind) {
        // Merging across facets would silently reclassify every item: a studio becoming a
        // series is not a spelling correction, and there is no way to undo it.
        throw new ValidationError("Tags can only be merged within the same facet");
    }

    // Both sides, because both documents change: the source's items gain the target's name
    // and the target's lose nothing but are re-read anyway when the vocabulary moves.
    const moved = tagRepo.mediaIdsWithTag(sourceTagId);
    const affected = [...new Set([...moved, ...tagRepo.mediaIdsWithTag(targetTagId)])];

    tagRepo.mergeTags(sourceTagId, targetTagId, { keepAlias, createdById: auth.userId });
    searchRepo.requestReindex(affected);
    tagsChangedOn(moved, target.kind, target.ownerId, [targetTagId]);
    vocabularyChanged(target.kind, target.ownerId);

    // What the *source* carried, counted before the merge. The union would overstate it with
    // items that already had the target, and the target's total afterwards would count items
    // this merge never touched -- and that total is the number a dialogue would quote.
    return { affected: moved.length };
};

/**
 * Facet counts for the current filter (§5c).
 *
 * The truncation flag matters more than it looks: a performer facet on a real library has
 * thousands of values, and a list that silently stops at twenty implies the other ones do
 * not exist. Saying "20 of 340" is the difference between a filter panel people trust and
 * one they work around.
 */
/**
 * A tag the caller owns, or a 404.
 *
 * Scope changes are the owner's alone — not an administrator's. `admin` curates the public
 * vocabulary, and moving somebody's private tag in or out of it is a decision about their
 * collection rather than about the library (§6). Not-found rather than forbidden, like every
 * other read of a private tag: forbidden confirms it exists.
 */
const ownedTag = (tagId: string, auth: AuthContext) => {
    const tag = tagRepo.findById(tagId);

    if (!tag || tag.ownerId !== auth.userId || !inRoom(tag, auth)) {
        throw new NotFoundError("Tag not found");
    }

    return tag;
};

/**
 * Publishes one of your private tags, with everything you have put it on (§6).
 *
 * Two shapes, decided by whether the public vocabulary already holds the name:
 *
 * - **It does not** — the tag itself moves. `setScope` rewrites `Tag.ownerId` and every
 *   `MediaTag.userId` together, because the two agreeing *is* the model's definition of scope.
 * - **It does** — the tag cannot move onto an occupied name, so its assignments move into the
 *   existing public tag and the private one is deleted. The items end up tagged either way,
 *   which is what was asked for; the name survives as the one everybody already uses.
 *
 * The second case is a cross-scope merge, which `mergeTags` refuses and should keep refusing.
 * The refusal is there so nobody can publish *somebody else's* private tagging; it must not
 * stop the owner publishing their own, and the guard above is what tells the two apart.
 *
 * Reindexing is not optional here. Public tags are in the search document and private ones are
 * not, so this is the one operation that changes what other people's searches return (§5c).
 */
export const publishTag = (tagId: string, auth: AuthContext): TagChangeResult => {
    const tag = ownedTag(tagId, auth);
    const into = tagRepo.resolveName(tag.domain, tag.kind, tag.name, null)?.tag.id;
    const { affected, aliasesDropped } = publishTags([tagId], auth);

    return {
        affected,
        ...(aliasesDropped ? { aliasesDropped } : {}),
        ...(into ? { foldedInto: into } : {}),
    };
};

/** Publishes several of your own at once, all or none (§6 "Tidying the vocabulary"). */
export const publishTags = (tagIds: string[], auth: AuthContext): TagSelectionResult => {
    const owned = [...new Set(tagIds)].map((tagId) => ownedTag(tagId, auth));

    const { affected, aliasesDropped } = db.transaction(() => {
        const moved = new Set<string>();
        let dropped = 0;

        for (const tag of owned) {
            /**
             * By name *or alias* (§5b "Aliases"). A private "Jane Smith" published into a library
             * that files that name as an alias of Jane Doe means Jane Doe, exactly as typing it
             * there would.
             */
            const existing = tagRepo.resolveName(tag.domain, tag.kind, tag.name, null)?.tag;

            /**
             * Aliases travel with the tag, less any the library already gives to another one. The
             * publish is the owner's decision and should not fail over a nickname, so those are
             * left behind and counted, and the screen says so.
             */
            dropped += tagRepo.dropClashingAliases(tag.id, null, existing?.id ?? null);

            const items = existing
                ? tagRepo.moveAssignments(tag.id, existing.id, null)
                : tagRepo.setScope(tag.id, null);

            for (const id of items) moved.add(id);

            changeLogRepo.record({
                entity: "media",
                entityId: tag.id,
                op: "update",
                detail: `tags:${tag.kind}`,
            });
        }

        return { affected: [...moved], aliasesDropped: dropped };
    })();

    searchRepo.requestReindex(affected);

    // Aliases another name in the library already holds were dropped, which changes the names.
    vocabulariesChanged(owned.map((tag) => ({ kind: tag.kind, ownerId: null })));

    return {
        tags: owned.length,
        affected: affected.length,
        ...(aliasesDropped > 0 ? { aliasesDropped } : {}),
    };
};

/**
 * A shared keyword the caller coined, which is what may be made private (§6).
 *
 * Only the person who coined it. "Nobody else has used it" is not ownership: without this,
 * anybody could take a name somebody else had just added to the library -- or one an
 * administrator had set up and not yet applied -- into their own private vocabulary, and it would
 * vanish from everybody else's. A tag whose coiner is unknown stays public.
 */
const coinedTag = (tagId: string, auth: AuthContext) => {
    const tag = tagRepo.findById(tagId);

    if (!tag || tag.ownerId !== null || tag.createdById !== auth.userId || !inRoom(tag, auth)) {
        throw new NotFoundError("Tag not found");
    }

    // Checked here as well as in the repo, for the message: a performer reaching this is a
    // request the UI never makes.
    if (!allowsPrivate(tag.kind)) {
        throw new ValidationError(PRIVATE_FACET_MESSAGE);
    }

    return tag;
};

/**
 * What moving a tag to the other system would do, for the confirmation (§6): the mover's to ask,
 * under the same rule as the move itself.
 */
export const previewTagMove = (tagId: string, auth: AuthContext): TagMovePreview => {
    const row = tagRepo.findById(tagId);
    const publishing = row !== undefined && row !== null && row.ownerId !== null;
    const tag = publishing ? ownedTag(tagId, auth) : coinedTag(tagId, auth);
    const joins = tagRepo.resolveName(
        tag.domain,
        tag.kind,
        tag.name,
        publishing ? null : auth.userId
    );

    return {
        joins: joins?.tag.name ?? null,
        others: publishing
            ? { items: 0, clips: 0, describes: 0, hearts: 0 }
            : tagRepo.usesByOthers(tagId, auth.userId),
    };
};

/**
 * Takes a tag you published back out of the library.
 *
 * **Only while you are the only person who has used it.** Once somebody else has applied it,
 * unpublishing takes a shared name away from everybody and strands their work — the same
 * objection `mergeTags` raises against folding the library's tag into a private one. The
 * confirmation says what stands in the way (`previewTagMove`); this is the rule itself.
 *
 * Where you already have a private tag of the name, or one with it as an alias, it joins that
 * one, as publishing joins the library's.
 */
export const unpublishTag = (tagId: string, auth: AuthContext): TagChangeResult => {
    const tag = coinedTag(tagId, auth);

    const { affected, aliasesDropped, into } = db.transaction(() => {
        const others = tagRepo.usesByOthers(tagId, auth.userId);

        if (others.items + others.clips + others.describes > 0) {
            throw new ConflictError(
                "Somebody else has used this tag, so it can no longer be made private"
            );
        }

        const existing = tagRepo.resolveName(tag.domain, tag.kind, tag.name, auth.userId)?.tag;
        // Aliases come along, less any your own vocabulary already gives to another tag.
        const dropped = tagRepo.dropClashingAliases(tagId, auth.userId, existing?.id ?? null);
        const items = existing
            ? tagRepo.moveAssignments(tagId, existing.id, auth.userId)
            : tagRepo.setScope(tagId, auth.userId);

        changeLogRepo.record({
            entity: "media",
            entityId: tagId,
            op: "update",
            detail: `tags:${tag.kind}`,
        });

        return { affected: items, aliasesDropped: dropped, into: existing?.id };
    })();

    searchRepo.requestReindex(affected);
    vocabulariesChanged([{ kind: tag.kind, ownerId: null }]);

    return {
        affected: affected.length,
        ...(aliasesDropped > 0 ? { aliasesDropped } : {}),
        ...(into ? { foldedInto: into } : {}),
    };
};

/**
 * The vocabulary, paged (§6): the library's, which anybody may read -- you cannot use a shared
 * vocabulary you cannot see -- and the caller's own, or either alone when `scope` asks for it.
 */
export const listVocabulary = (query: VocabularyQuery, auth: AuthContext): VocabularyResponse => {
    const { rows, total } = tagRepo.listVocabulary(
        roomOf(auth),
        vocabularyOf(auth, query.kind, query.scope),
        {
            kind: query.kind,
            search: query.search,
            limit: query.limit,
            offset: query.offset,
        }
    );

    // Its rows open the edit form, which would otherwise save a tag's links as none.
    const links = tagLinkRepo.linksByTag(rows.map((row) => row.id));
    const describes = tagKeywordRepo.describedCounts(rows.map((row) => row.id));

    return {
        tags: rows.map((row) => ({
            ...toTag(row),
            links: links.get(row.id) ?? [],
            describes: describes.get(row.id),
        })),
        total,
    };
};

/**
 * How many candidates to sample per thumbnail wanted.
 *
 * For a sample drawn before access and hiding are applied, which a tag whose items are mostly in
 * a library this viewer cannot open would otherwise leave nearly empty. Twice is plenty: the
 * common case is a household where everybody can see everything. A strip needs none
 * (`sampleMediaIdsByTag` is told who is looking).
 */
const SAMPLE_OVERSAMPLE = 2;

/**
 * Sampled items per tag, as tiles the viewer may open, in the seed's order.
 *
 * The shape `playlistService.coversFor` uses, for its reason: one sample for the page, one
 * access-checked read for every id in it, and nothing per row.
 */
function* stripsReads(
    tagIds: string[],
    owner: tagRepo.TagVocabulary,
    seed: number,
    length: number,
    auth: AuthContext
): ReadPlan<Map<string, MediaListItem[]>> {
    const sampled = yield* read(
        "sampleMediaIdsByTag",
        tagIds,
        owner,
        rowidShuffleParams(seed),
        length,
        viewerOf(auth)
    );

    return yield* visibleStripsReads(sampled, length, auth);
}

/** Who a tag count is for: it has to match the grid this viewer would open from it. */
const viewerOf = (auth: AuthContext): tagRepo.TagViewer => ({
    userId: auth.userId,
    rootIds: auth.accessibleRootIds,
});

/** Sampled ids, keyed however the sampler keys them, as the tiles the viewer may open. */
function* visibleStripsReads(
    sampled: Map<string, string[]>,
    length: number,
    auth: AuthContext
): ReadPlan<Map<string, MediaListItem[]>> {
    const rows = yield* read(
        "listByIds",
        [...new Set([...sampled.values()].flat())],
        auth.userId,
        auth.accessibleRootIds
    );
    const visible = new Map((yield* listPage(rows, auth.userId)).map((item) => [item.id, item]));

    return new Map(
        [...sampled].map(([key, ids]) => [
            key,
            ids
                .map((id) => visible.get(id))
                .filter((item): item is MediaListItem => item !== undefined)
                .slice(0, length),
        ])
    );
}

const visibleStrips = (
    ...args: Parameters<typeof visibleStripsReads>
): Map<string, MediaListItem[]> => runNow(visibleStripsReads(...args));

/**
 * What else is on this tag's items, facet by facet, as its page shows them (§6 "Found with").
 *
 * Each facet's most shared, and -- where the page's plan asks it (`companionPlan`) -- those this
 * tag is the most of, by share of their own items. Strips only for the facets the page draws as
 * strips, sampled in one statement for all of them.
 *
 * The companions are the library's tags and the viewer's own private keywords
 * (`tagRepo.companions`), never somebody else's private tag.
 */
const companionsFor = (
    tagId: string,
    pageKind: string,
    seed: number,
    auth: AuthContext
): CompanionFacet[] => {
    const viewer = viewerOf(auth);
    const byKind = new Map<string, tagRepo.CompanionRow[]>();

    // Most shared first, as the repo orders them.
    for (const row of tagRepo.companions(tagId, COMPANION_SHARE_POOL, viewer)) {
        byKind.set(row.kind, [...(byKind.get(row.kind) ?? []), row]);
    }

    const facets = [...byKind].map(([kind, rows]) => ({
        kind,
        rows,
        plan: companionPlan(pageKind, kind),
    }));

    // The shares: each candidate's own count, in one statement for every facet that asks.
    const candidates = facets.flatMap((facet) =>
        facet.plan.mostOf
            ? facet.rows.filter((row) => row.shared >= COMPANION_SHARE_MIN)
            : facet.plan.totals
              ? facet.rows.slice(0, facet.plan.shown)
              : []
    );
    const totals = tagRepo.visibleItemCounts(
        candidates.map((row) => row.tagId),
        viewer
    );
    const share = (row: tagRepo.CompanionRow): number => row.shared / (totals.get(row.tagId) ?? 1);

    const chosen = facets.map((facet) => ({
        ...facet,
        mostShared: facet.rows.slice(0, facet.plan.shown),
        mostOf: facet.plan.mostOf
            ? facet.rows
                  .filter((row) => row.shared >= COMPANION_SHARE_MIN && totals.has(row.tagId))
                  .sort((a, b) => share(b) - share(a) || b.shared - a.shared)
                  .slice(0, facet.plan.shown)
            : [],
    }));

    const stripIds = chosen
        .filter((facet) => facet.plan.strips)
        .flatMap((facet) => facet.mostShared.slice(0, COMPANION_STRIPS).map((row) => row.tagId));
    const strips = visibleStrips(
        tagRepo.sampleSharedMediaIds(
            tagId,
            stripIds,
            rowidShuffleParams(seed),
            TAG_STRIP_LENGTH,
            viewer
        ),
        TAG_STRIP_LENGTH,
        auth
    );
    const pictures = shownPicturesFor(
        [
            ...new Set(
                chosen.flatMap((facet) =>
                    [...facet.mostShared, ...facet.mostOf].map((row) => row.tagId)
                )
            ),
        ],
        auth
    );
    // On a keyword's page, who also carries the keyword itself.
    const carriers =
        pageKind === "tag"
            ? tagKeywordRepo.carriersAmong(
                  tagId,
                  chosen.flatMap((facet) => facet.mostShared.map((row) => row.tagId))
              )
            : new Set<string>();
    const companion = (
        { found: _found, ...row }: tagRepo.CompanionRow,
        withTotal: boolean
    ): TagCompanion => ({
        ...row,
        onThem: carriers.has(row.tagId),
        total: withTotal ? (totals.get(row.tagId) ?? null) : null,
        picture: pictures.get(row.tagId) ?? null,
        strip: strips.get(row.tagId) ?? [],
    });

    return chosen.map((facet) => ({
        kind: facet.kind,
        found: facet.rows[0].found,
        mostShared: facet.mostShared.map((row) => companion(row, facet.plan.totals)),
        mostOf: facet.mostOf.map((row) => companion(row, true)),
    }));
};

/**
 * One facet, a page at a time, each tag with a filmstrip (§6 "Tags"): the library's and the
 * caller's own in one order, or either alone when `scope` asks for it.
 */
function* browseTagsReads(query: TagBrowseQuery, auth: AuthContext): ReadPlan<TagBrowseResponse> {
    const owner = vocabularyOf(auth, query.kind);
    const { rows, hasMore, tally } = yield* read("browseTags", roomOf(auth), owner, {
        kind: query.kind,
        search: query.search,
        sort: query.sort,
        direction: query.direction,
        shuffle: rowidShuffleParams(query.seed),
        viewerId: auth.userId,
        rootIds: auth.accessibleRootIds,
        scope: query.scope,
        favorite: query.favorite,
        honored: query.honored,
        picture: query.picture,
        sharpness: query.sharpness,
        photos: query.photos,
        clips: query.clips,
        named: query.named,
        links: query.links,
        unused: query.unused,
        // The pairs are administrators' (§5f "One person, two tags"), and so is asking for them.
        duplicates: query.duplicates && auth.scopes.includes("admin"),
        size: query.size,
        rating: query.rating,
        keywords: query.keywords,
        keywordMatch: query.keywordMatch,
        notKeywords: query.notKeywords,
        keywordsOn: query.keywordsOn,
        keywordAmount: query.keywordAmount,
        limit: TAG_BROWSE_PAGE_SIZE,
        offset: query.page * TAG_BROWSE_PAGE_SIZE,
    });

    const strips = yield* stripsReads(
        rows.map((row) => row.id),
        owner,
        query.seed,
        TAG_STRIP_LENGTH,
        auth
    );

    const pictures = yield* shownPicturesReads(
        rows.map((row) => row.id),
        auth
    );
    // A row's own menu opens the edit form, which would otherwise save its links as none.
    const links = yield* read(
        "tagLinks",
        rows.map((row) => row.id)
    );
    const describes =
        query.kind === "tag"
            ? yield* read(
                  "describedCounts",
                  rows.map((row) => row.id)
              )
            : null;
    const reach =
        query.kind === "tag"
            ? yield* read(
                  "keywordReachOf",
                  rows.map((row) => row.id),
                  viewerOf(auth)
              )
            : null;
    const keywords =
        query.rowKeywords && isDescribedKind(query.kind) ? new Map<string, RowKeyword[]>() : null;

    if (keywords) {
        const found = yield* read(
            "rowKeywords",
            roomOf(auth),
            rows.map((row) => row.id),
            ROW_ITEM_KEYWORDS,
            viewerOf(auth)
        );

        for (const { carrierId, onThem, ...keyword } of found) {
            const theirs = keywords.get(carrierId) ?? [];

            theirs.push({ ...keyword, onThem: onThem === 1 });
            keywords.set(carrierId, theirs);
        }
    }

    return {
        rows: rows.map((row) => ({
            // Spelled out: `toTag` keys its listing fields on `mediaCount`, which a browse row
            // splits by kind, so without this the row's aliases never reached the page.
            tag: {
                ...toTag(row),
                coined: row.createdById === auth.userId,
                aliases: row.aliases,
                links: links.get(row.id) ?? [],
                picture: pictures.get(row.id) ?? null,
                describes: describes?.get(row.id),
            },
            favorite: row.favorite === 1,
            videoCount: row.videoCount,
            imageCount: row.imageCount,
            clipCount: row.clipCount,
            averageRating: row.averageRating,
            lastTaggedAt: row.lastTaggedAt,
            createdAt: row.createdAt,
            strip: strips.get(row.id) ?? [],
            picked:
                row.pickedItems === null
                    ? null
                    : { onThem: row.pickedOnThem === 1, items: row.pickedItems },
            keywords: keywords ? (keywords.get(row.id) ?? []) : null,
            reach: reach ? (reach.get(row.id) ?? { performer: 0, source: 0 }) : null,
        })),
        tally,
        page: query.page,
        hasMore,
    };
}

export const browseTags = (query: TagBrowseQuery, auth: AuthContext): TagBrowseResponse =>
    runNow(browseTagsReads(query, auth));

/**
 * `browseTags` on a reader thread, for the route (§20 "Reads off the thread"): the page's counts
 * and the rows of its filmstrips were 0.5-2.5 s of the web's thread on a cold NAS, every page of
 * the Tags screen (2026-12-02, `[stall]`).
 */
export const browseTagsOffThread = (
    query: TagBrowseQuery,
    auth: AuthContext,
    signal?: AbortSignal
): Promise<TagBrowseResponse> => runOffThread(browseTagsReads(query, auth), signal);

/**
 * Sets the viewer's own marks on a tag: the heart, and the honors above it (§6 "Favourite tags",
 * "Honors"). Which kinds can be honored is `canHonor`'s to say.
 *
 * Anybody signed in, on any tag they can see: it is their own mark, like an item's heart, so
 * there is no curator check and no ChangeLog row. A private tag that is not theirs is "not
 * found", the same answer every other path gives about somebody else's vocabulary.
 */
export const setTagMarks = (
    tagId: string,
    patch: UserTagPatch,
    auth: AuthContext
): UserTagMarks => {
    const row = tagRepo.findById(tagId);

    if (!row || !visibleTo(row, auth)) {
        throw new NotFoundError("Tag not found");
    }

    if (patch.honored && !canHonor(row.kind)) {
        throw new ValidationError("Honours are for performers only");
    }

    if (patch.favorite !== undefined) {
        userTagRepo.setFavorite(auth.userId, tagId, patch.favorite);
    }
    if (patch.honored !== undefined) {
        userTagRepo.setHonored(auth.userId, tagId, patch.honored);
    }

    return {
        favorite: userTagRepo.isFavorite(auth.userId, tagId),
        honored: userTagRepo.isHonored(auth.userId, tagId),
    };
};

/** The tags this viewer has honored in this room (§6 "Honors"). */
export const honoredTags = (auth: AuthContext): HonoredTagsResponse => ({
    tags: userTagRepo.honoredTags(roomOf(auth), auth.userId),
});

/**
 * Notes that this viewer has just filtered by a tag, so the panel offers it first next time
 * (§14e "Which chips a facet shows"). One person's private state, like a favourite: no curator,
 * no ChangeLog row.
 */
export const recordTagPick = (tagId: string, auth: AuthContext): void => {
    visibleTag(tagId, auth);
    userTagRepo.recordPick(auth.userId, tagId);
};

/** Items per shelf on a tag's page: as many as a home shelf, drawn the same way (`TileGrid`). */
const PROFILE_SHELF = SHELF_TILES;

/** Candidates for a tag's stand-in picture, the first the viewer can see being the one shown. */
const STAND_IN_SAMPLE = 4;

/**
 * Several statements read as one snapshot (§20), `mediaService.listMedia`'s helper for its
 * reason: outside a transaction each statement starts from a cache the worker's last commit
 * emptied. Deferred, never the web default `IMMEDIATE` -- a read must not take the write lock.
 * Nested in a caller's transaction it is a savepoint and changes nothing.
 */
const inOneSnapshot = <T>(run: () => T): T => db.transaction(run).deferred();

/** The tag, if this viewer may see it; "not found" otherwise, for every path that opens one. */
const visibleTag = (tagId: string, auth: AuthContext): tagRepo.TagRow => {
    const row = tagRepo.findById(tagId);

    if (!row || !visibleTo(row, auth)) {
        throw new NotFoundError("Tag not found");
    }

    return row;
};

/**
 * One tag's page: the picture, the counts and its shelves (§6 "A tag's shelves").
 *
 * One request for all of it, for the room's reason (`homeService`): a page assembling itself
 * shelf by shelf over a slow link reads as broken rather than as loading. Every shelf is a
 * library query -- the same `MediaQuery` the grid behind its heading runs (`tagShelfQuery`) -- so
 * a shelf and the page it leads to cannot disagree about what "top rated" means.
 *
 * **Recently added, then the day's three, then the photos.** The three are drawn from a pool by
 * the seed (`tagShelfDraw`), and a drawn shelf with nothing on it gives way to the next, so the
 * page asks four or five questions rather than eleven. **A sample repeats nothing**: each shelf
 * skips what an earlier one took, asking for a few more to make up for them. Top rated and Your
 * hearts promise the whole answer, so they show it whatever else does (`WHOLE_TRUTH_SHELVES`).
 *
 * **"Found with" is not here** (`getTagCompanions`), nor the "With …" shelf's items, which come
 * from it: the profile only names that shelf's place.
 *
 * **The prints are not here either** (`tagPrintService`): they have a seed of their own.
 *
 * Read under one snapshot, so the shelves' walks and hydrations share one warm cache.
 */
function* tagProfileReads(tagId: string, seed: number, auth: AuthContext): ReadPlan<TagProfile> {
    const row = yield* read("findTag", tagId);

    if (!row || !visibleTo(row, auth)) {
        throw new NotFoundError("Tag not found");
    }

    const counts = yield* read("tagCountByKind", tagId, viewerOf(auth));
    const kind = tagProfileKind(counts);
    const aliases = (yield* read("tagAliases", [tagId])).get(tagId) ?? [];
    const links = (yield* read("tagLinks", [tagId])).get(tagId) ?? [];
    const picture = (yield* shownPicturesReads([tagId], auth)).get(tagId) ?? null;
    // Beside the name of a tag with no picture. It keeps to the videos when there are any
    // (`sampleMediaIdsByTag`); a few, so one that has gone since does not leave it empty.
    const standIn = picture
        ? null
        : ((yield* stripsReads([tagId], row.ownerId, seed, STAND_IN_SAMPLE, auth)).get(
              tagId
          )?.[0] ?? null);
    const favorite = yield* read("isFavoriteTag", auth.userId, tagId);
    const ratings = yield* ratingsReads(tagId, auth);
    const keywords = isDescribedKind(row.kind)
        ? (yield* read("keywordsCarriedBy", [tagId], auth.userId)).map(toCarried)
        : [];
    const describes = row.kind === "tag" ? yield* describesReads(tagId, auth) : [];
    const taken = new Set<string>();

    /** A shelf's items, or null for one with nothing on it that an earlier shelf has not shown. */
    function* shelf(id: TagShelfId): ReadPlan<TagShelf | null> {
        const query = tagShelfQuery(id, kind);

        if (!query) return null;

        const length = tagShelfLength(id);
        // Sorted, never shuffled, so no kept order and no `join` after this plan's first read.
        const ask = (limit: number) =>
            listMediaReads(
                {
                    page: 0,
                    direction: "desc",
                    ...query,
                    kind,
                    tags: [tagId],
                    limit,
                } as MediaQuery,
                auth
            );
        const isFresh = (item: MediaListItem) => !taken.has(item.id);
        let shown: MediaListItem[];

        if (WHOLE_TRUTH_SHELVES.has(id)) {
            shown = (yield* ask(length)).items;
            if (!shown.some(isFresh)) return null;
        } else {
            const all = length + taken.size;
            const first = Math.min(all, length * 2);
            let { items } = yield* ask(first);

            // Rarely, more was taken than the first ask allowed for: ask past all of it.
            if (first < all && items.length === first && items.filter(isFresh).length < length) {
                items = (yield* ask(all)).items;
            }

            shown = items.filter(isFresh).slice(0, length);
        }

        for (const item of shown) taken.add(item.id);

        return shown.length > 0 ? { id, items: shown } : null;
    }

    const recent = yield* shelf("recent");
    const drawn: TagShelf[] = [];

    const pool = tagShelfDraw(tagId, seed, kind);

    // As many as are still wanted at a time, so they can claim their items in their own order;
    // round again for any that came back with nothing.
    while (drawn.length < TAG_SHELF_MIX && pool.length > 0) {
        for (const id of tagShelfClaims(pool.splice(0, TAG_SHELF_MIX - drawn.length))) {
            // Filled by the page from "Found with", which it asks for on its own.
            const next = id === "with" ? { id, items: [] } : yield* shelf(id);

            if (next) drawn.push(next);
        }
    }

    // The photographs of a tag with videos, which the shelves above keep to (§14e): shuffled
    // by the same seed, so "See all" opens on the same order.
    const photos =
        kind === "video" && counts.imageCount > 0
            ? ((yield* visibleStripsReads(
                  new Map([
                      [
                          tagId,
                          yield* read(
                              "samplePhotoIdsOfTag",
                              tagId,
                              row.ownerId,
                              rowidShuffleParams(seed),
                              PROFILE_SHELF * SAMPLE_OVERSAMPLE
                          ),
                      ],
                  ]),
                  PROFILE_SHELF,
                  auth
              )).get(tagId) ?? [])
            : [];

    return {
        tag: {
            ...toTag(row),
            coined: row.createdById === auth.userId,
            aliases,
            links,
            picture,
        },
        favorite,
        ...counts,
        standIn,
        ratings,
        keywords,
        describes,
        // The newest of what it shows heads Recently added, which no shelf precedes.
        latestAddedAt: recent?.items[0]?.addedAt ?? null,
        shelves: [
            ...(recent ? [recent] : []),
            ...arrangeTagShelves(drawn.map((next) => next.id)).map((id) =>
                drawn.find((next) => next.id === id)!
            ),
            ...(photos.length > 0 ? [{ id: "photos" as const, items: photos }] : []),
        ],
    };
}

const toCarried = (row: tagKeywordRepo.CarriedKeywordRow): CarriedKeyword => ({
    tagId: row.tagId,
    name: row.name,
    private: row.private === 1,
    count: row.count,
});

/** The performers and sources a keyword is on, a page's worth of each with their pictures. */
function* describesReads(keywordId: string, auth: AuthContext): ReadPlan<DescribedTags[]> {
    const rows = yield* read("tagsDescribedBy", keywordId, DESCRIBED_TAGS_SHOWN);
    const pictures = yield* picturesReads(
        rows.map((row) => row.id),
        auth
    );

    return describedKinds.flatMap((kind) => {
        const mine = rows.filter((row) => row.kind === kind);

        return mine.length === 0
            ? []
            : [
                  {
                      kind,
                      total: mine[0]!.total,
                      tags: mine.map((row) => ({
                          tagId: row.id,
                          name: row.name,
                          picture: pictures.get(row.id) ?? null,
                      })),
                  },
              ];
    });
}

/** A histogram's columns, how many they hold and their mean, from one row of counts. */
const histogram = (
    row: tagRepo.RatingCountsRow
): { counts: number[]; rated: number; average: number | null } => {
    const counts = [row.rating1, row.rating2, row.rating3, row.rating4, row.rating5];
    const rated = counts.reduce((sum, count) => sum + count, 0);
    const total = counts.reduce((sum, count, index) => sum + count * (index + 1), 0);

    return { counts, rated, average: rated > 0 ? total / rated : null };
};

/** The viewer's ratings of a tag's videos (§6 "A tag's ratings"). */
function* ratingsReads(tagId: string, auth: AuthContext): ReadPlan<TagRatings> {
    const mine = yield* read("tagRatingCounts", tagId, viewerOf(auth));

    return {
        mine: { ...histogram(mine), unwatched: mine.unwatched, lastViewedAt: mine.lastViewedAt },
    };
}

function* roomRatingsReads(auth: AuthContext): ReadPlan<RoomRatings> {
    return histogram(yield* read("roomRatingCounts", viewerOf(auth)));
}

/** The room's ratings, for the ghost behind any tag's: a reader's work, being cold when it is. */
export const getRoomRatingsOffThread = (auth: AuthContext): Promise<RoomRatings> =>
    runOffThread(roomRatingsReads(auth));

/**
 * The card that opens over a tag's name (§6 "A tag's peek card"): the tag, its counts, the
 * viewer's ratings of it and their best-rated few.
 *
 * The strip is the page's "Top rated" shelf, cut short -- the same library query, so the card
 * and the shelf agree -- topped up from the tag's shuffle when fewer than four are rated, so a
 * tag nobody has judged yet still shows what it is.
 */
function* tagPeekReads(tagId: string, seed: number, auth: AuthContext): ReadPlan<TagPeek> {
    const row = yield* read("findTag", tagId);

    if (!row || !visibleTo(row, auth)) {
        throw new NotFoundError("Tag not found");
    }

    const counts = yield* read("tagCountByKind", tagId, viewerOf(auth));
    const aliases = (yield* read("tagAliases", [tagId])).get(tagId) ?? [];
    const links = (yield* read("tagLinks", [tagId])).get(tagId) ?? [];
    const picture = (yield* shownPicturesReads([tagId], auth)).get(tagId) ?? null;
    const favorite = yield* read("isFavoriteTag", auth.userId, tagId);
    const ratings = yield* ratingsReads(tagId, auth);
    const strip =
        counts.videoCount > 0 && ratings.mine.rated > 0
            ? (yield* listMediaReads(
                  {
                      page: 0,
                      direction: "desc",
                      sort: "rating",
                      minRating: 1,
                      kind: "video",
                      tags: [tagId],
                      limit: TAG_PEEK_STRIP,
                  } as MediaQuery,
                  auth
              )).items
            : [];

    if (strip.length < TAG_PEEK_STRIP) {
        const shown = new Set(strip.map((item) => item.id));
        const shuffled =
            (yield* stripsReads([tagId], row.ownerId, seed, TAG_PEEK_STRIP * 2, auth)).get(tagId) ??
            [];

        strip.push(
            ...shuffled
                .filter((item) => !shown.has(item.id))
                .slice(0, TAG_PEEK_STRIP - strip.length)
        );
    }

    return {
        tag: {
            ...toTag(row),
            coined: row.createdById === auth.userId,
            aliases,
            links,
            picture,
        },
        favorite,
        ...counts,
        ratings,
        strip,
    };
}

/** `tagPeekReads` on a reader thread: it opens on a hover, so it must never hold up a page. */
export const getTagPeekOffThread = (
    tagId: string,
    seed: number,
    auth: AuthContext
): Promise<TagPeek> => runOffThread(tagPeekReads(tagId, seed, auth));

export const getTagProfile = (tagId: string, seed: number, auth: AuthContext): TagProfile =>
    inOneSnapshot(() => runNow(tagProfileReads(tagId, seed, auth)));

/**
 * `getTagProfile` on a reader thread, for the route (§20 "Reads off the thread"): opening a tag
 * froze the whole site for 3 s on a cold NAS (2026-11-28, `[stall]`).
 */
export const getTagProfileOffThread = (
    tagId: string,
    seed: number,
    auth: AuthContext
): Promise<TagProfile> => runOffThread(tagProfileReads(tagId, seed, auth));

/**
 * "Found with" for one tag's page, asked for after the page has drawn (§6 "Found with", §20).
 *
 * The same visibility rule as the page -- a tag this viewer may not open is "not found" here
 * too, so the second request cannot confirm what the first one denies -- and the same seed, so
 * the strips stay put for the visit. A private tag has them as a library one does, since only
 * its owner reaches this far.
 *
 * One snapshot for the four statements -- who, how many items of their own (for the shares),
 * which of their shared items, and those items as tiles (one `listByIds` for every strip,
 * `visibleStrips`) -- since they walk the same assignments one after the other.
 */
export const getTagCompanions = (
    tagId: string,
    seed: number,
    auth: AuthContext
): TagCompanionsResponse => {
    const row = visibleTag(tagId, auth);

    return { facets: inOneSnapshot(() => companionsFor(tagId, row.kind, seed, auth)) };
};

/**
 * How long one answer for the panel's values stands (§20 "Facets without counts").
 *
 * The values and their library-wide counts are the same for every filter, and on the NAS the
 * read is seconds: one join over every assignment, grouped. A minute means a panel opened on
 * every page of a session pays for it about once, and a tag applied here turns up in the
 * panel within that minute rather than at once -- a fair price for a list that is otherwise
 * read on every filter change.
 */
const FACET_VALUES_TTL_MS = 60_000;

/**
 * How many of somebody's recent picks a facet offers before its most used (§14e "Which chips a
 * facet shows"). Enough for the handful of people somebody keeps coming back to, and well short
 * of the twenty chips, so the library's own most used still have room.
 */
const RECENT_PICKS_PER_FACET = 8;

/** Keyed by vocabulary, depth and search; a handful of entries in practice. */
const facetValuesCache = createTtlCache<FacetValueRow[]>(FACET_VALUES_TTL_MS, 64);

/** Which tab the filter panel is answering for, as far as its values care (§14e). */
export interface FacetTab {
    /** Clips, Stills or All; `null` for Videos and Photos. */
    kind: LibraryTab | null;
    /** The Clips tab's "Tags may be on the clip's video". */
    orVideo: boolean;
}

/**
 * The items' facet values with the viewer's clip tags folded in, for the Clips and All tabs.
 *
 * A tag on both counts both -- on All that is what picking it finds. One only clips carry joins
 * its facet and its facet's total, so the find box still says how many it searches. `totals` is
 * updated in place; the item rows' own totals are already in it.
 */
const mergeClipValues = (
    values: FacetValueRow[],
    clipValues: FacetValueRow[],
    totals: Map<string, number>
): FacetValueRow[] => {
    const clipUses = new Map(clipValues.map((row) => [row.tagId, row.uses]));
    const listed = new Set(values.map((row) => row.tagId));
    const merged = values.map((row) => ({
        ...row,
        uses: row.uses + (clipUses.get(row.tagId) ?? 0),
    }));

    for (const row of clipValues) {
        if (listed.has(row.tagId)) continue;

        merged.push(row);
        totals.set(row.kind, (totals.get(row.kind) ?? 0) + 1);
    }

    return merged;
};

/**
 * The filter panel's facets: a complete list of values, each with how many items carry it
 * across the library (§5c, §20 "Facets without counts").
 *
 * **The list comes from the vocabulary**, where it is complete by construction. Values used to
 * be found by scanning the filtered media and grouping the tags on it, which had to stop at a
 * sample, so a keyword on a single video often had no chip at all.
 *
 * **The numbers are not the filter's.** They were, exactly -- "what this chip would leave",
 * with "any of" groups counted without their own facet -- and that was the slowest read the
 * library made: seconds on the NAS, asked again on every filter, sort and search change, and
 * sharing the disks with the grid beside it. The panel's job is to offer the tags; the chip's
 * number now says how much each one is used, which does not move with the filter, and so one
 * answer serves every filter for `FACET_VALUES_TTL_MS`.
 *
 * Only the filter's *tag ids* are asked for, never the filter: every tag it names is drawn,
 * first, even past the cap, because each is a control that undoes part of the current filter.
 */
function* facetsReads(
    selectedTagIds: string[],
    auth: AuthContext,
    perFacetLimit = 20,
    /**
     * Facets the caller has asked to see in full (§5c).
     *
     * A list rather than a flag, because expanding is per facet: asking to see every
     * performer says nothing about wanting every tag.
     */
    expanded: string[] = [],
    /**
     * Narrows the values by name, for the box in the expanded view.
     *
     * Server-side rather than filtering what was already sent, and that is the point of it:
     * the expanded list is a ceiling of `FACET_EXPANDED_LIMIT`, so a performer past it could
     * not be found by typing their name into a list that never contained them. Searching the
     * vocabulary reaches every value the facet has.
     */
    search?: string,
    /**
     * The library tab the panel is beside (§14e "What a kind is"). On Clips the values are the
     * tags your clips carry, counted in clips; on All those are added to the items' own. Every
     * other tab reads the item vocabulary alone -- a still has no tags but its video's.
     */
    tab: FacetTab = { kind: null, orVideo: false }
): ReadPlan<{ facets: Facet[] }> {
    const limitFor = (kind: string): number =>
        expanded.includes(kind) ? FACET_EXPANDED_LIMIT : perFacetLimit;

    /**
     * The tags this viewer would rather see as chips: recent picks, then favourites (§14e
     * "Which chips a facet shows"). Not while a name is being searched for -- the find box
     * wants what matches, not what was picked -- and not for a facet asked for in full.
     */
    const preferred: string[] = [];

    if (!search && expanded.length === 0) {
        const room = roomOf(auth);
        const recent = yield* read("recentTagPicks", room, auth.userId, RECENT_PICKS_PER_FACET);
        const favorites = yield* read("favoriteTags", room, auth.userId);
        /** Per facet, no more than the chips could show: the rest would be counted for nothing. */
        const taken = new Map<string, number>();

        for (const row of [...recent, ...favorites]) {
            const count = taken.get(row.kind) ?? 0;

            if (count >= perFacetLimit || preferred.includes(row.tagId)) continue;

            taken.set(row.kind, count + 1);
            preferred.push(row.tagId);
        }
    }

    const owner: tagRepo.TagVocabulary = { viewer: auth.userId };
    const options = {
        // In the cache key too: one room's values are never served to another (§21).
        domain: roomOf(auth),
        owner,
        search,
        limit: expanded.length > 0 ? FACET_EXPANDED_LIMIT : perFacetLimit,
    };
    const key = JSON.stringify(options);

    /**
     * One read at the largest limit any facet needs, trimmed per kind afterwards.
     *
     * Two reads to fetch two depths would pay for the vocabulary scan twice to save a few
     * hundred rows inside one process.
     */
    let values: FacetValueRow[] = [];
    const totals = new Map<string, number>();

    if (tab.kind !== "clip") {
        const cached = facetValuesCache.peek(key);

        values = cached ?? (yield* read("listFacetValues", options));
        if (!cached) facetValuesCache.set(key, values);
        for (const row of values) totals.set(row.kind, row.total);
    }

    if (tab.kind === "clip" || tab.kind === "all") {
        const clipValues = yield* read("listClipFacetValues", {
            domain: options.domain,
            owner,
            search,
            userId: auth.userId,
            accessibleRootIds: auth.accessibleRootIds,
            orVideo: tab.kind === "clip" && tab.orVideo,
        });

        values = mergeClipValues(values, clipValues, totals);
    }

    /**
     * Selections, and preferred tags, the vocabulary page did not reach, counted on their own.
     *
     * Library-wide like the rest, so with no filter: per tag, the cost is that tag's
     * assignments. Somebody else's private tag is not counted, but absent (§6).
     */
    const listed = new Set(values.map((row) => row.tagId));
    const unlisted = [...new Set([...selectedTagIds, ...preferred])].filter(
        (tagId) => !listed.has(tagId)
    );
    const selected =
        unlisted.length === 0
            ? []
            : (yield* read(
                  "facetCountsForTags",
                  mediaQuerySchema.parse({}),
                  auth.userId,
                  auth.accessibleRootIds,
                  unlisted
              )).map((row) =>
                  // Every tag your clips carry is listed, so on Clips one picked that is
                  // not finds none; its item count would promise what the grid cannot show.
                  tab.kind === "clip" ? { ...row, count: 0 } : row
              );

    const facets = buildFacets({
        limitFor,
        values,
        selected: selected.map((row) => ({ ...row, uses: row.count })),
        totals,
        selectedTagIds,
        preferred,
        order: listFacetKinds(auth),
    });

    // The Favourites ♥ chip (§14e): how many of each facet's tags the viewer has marked.
    for (const facet of facets) {
        facet.favorites = yield* read("favoriteTagCount", roomOf(auth), auth.userId, facet.kind);
    }

    // Searched for by name: the match may be on an alias, which the box then says (§5b "Aliases").
    if (search) {
        const values = facets.flatMap((facet) => facet.values);
        const aliases = yield* read(
            "tagAliases",
            values.map((value) => value.tagId)
        );

        for (const value of values) value.aliases = aliases.get(value.tagId) ?? [];
    }

    return { facets };
}

/**
 * `facetsReads` with its statements on a reader thread (§20 "Reads off the thread").
 *
 * The vocabulary read behind the panel is seconds on the NAS when it is not cached, and the
 * panel is the only caller, so there is no synchronous twin.
 */
export const getFacets = (...args: Parameters<typeof facetsReads>): Promise<{ facets: Facet[] }> =>
    runOffThread(facetsReads(...args));

/**
 * The names a filter's tag ids go by, for the chips above the grid and anything describing the
 * filter in words (§14e). A lookup by id per tag, apart from the facets so it costs nothing.
 */
export const getTagNames = (tagIds: string[], auth: AuthContext): TagNamesResponse => ({
    referencedTags: referencedTagsOf(tagIds, auth),
});

/**
 * Names for the tag ids a filter carries, as far as this viewer may see them (§14e).
 *
 * Somebody else's private tag is left out rather than named: an id in a shared address is not
 * a reason to tell the person holding it what the tag is called.
 */
const referencedTagsOf = (tagIds: string[], auth: AuthContext): Record<string, ReferencedTag> =>
    Object.fromEntries(
        tagIds.flatMap((tagId) => {
            const row = tagRepo.findById(tagId);

            return row && visibleTo(row, auth)
                ? [[tagId, { name: row.name, kind: row.kind, private: row.ownerId !== null }]]
                : [];
        })
    );
