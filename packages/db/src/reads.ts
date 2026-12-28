import * as appearanceRepo from "./repos/appearanceRepo.js";
import * as artifactRepo from "./repos/artifactRepo.js";
import * as clipRepo from "./repos/clipRepo.js";
import * as collectionBookmarkRepo from "./repos/collectionBookmarkRepo.js";
import * as collectionPinRepo from "./repos/collectionPinRepo.js";
import * as dupeRepo from "./repos/dupeRepo.js";
import * as faceRepo from "./repos/faceRepo.js";
import * as faceSearchRepo from "./repos/faceSearchRepo.js";
import * as healthRepo from "./repos/healthRepo.js";
import * as homeDeckRepo from "./repos/homeDeckRepo.js";
import * as jobRepo from "./repos/jobRepo.js";
import * as libraryRepo from "./repos/libraryRepo.js";
import * as mediaAttributeRepo from "./repos/mediaAttributeRepo.js";
import * as mediaRepo from "./repos/mediaRepo.js";
import * as mediaTextRepo from "./repos/mediaTextRepo.js";
import * as nameProposalRepo from "./repos/nameProposalRepo.js";
import * as pageRepo from "./repos/pageRepo.js";
import * as playlistRepo from "./repos/playlistRepo.js";
import * as pourRepo from "./repos/pourRepo.js";
import * as reelRepo from "./repos/reelRepo.js";
import * as reviewPassRepo from "./repos/reviewPassRepo.js";
import * as scanRepo from "./repos/scanRepo.js";
import * as stageRepo from "./repos/stageRepo.js";
import * as tagKeywordRepo from "./repos/tagKeywordRepo.js";
import * as keywordReachRepo from "./repos/keywordReachRepo.js";
import * as tagLinkRepo from "./repos/tagLinkRepo.js";
import * as tagPictureRepo from "./repos/tagPictureRepo.js";
import * as printFrameRepo from "./repos/printFrameRepo.js";
import * as tagPrintRepo from "./repos/tagPrintRepo.js";
import * as tagRepo from "./repos/tagRepo.js";
import * as userTagRepo from "./repos/userTagRepo.js";

/**
 * The statements a request may run off the web process's thread (§20 "Reads off the thread").
 *
 * Each is an ordinary repo function, named here so a reader thread can find it by name: a
 * function cannot cross a thread boundary, a string can. Only the reads that showed up in
 * `[slow]` are listed -- the grid's walk and hydration, the kept-order walks, the tiles' tags and
 * the filter panel's counts. Everything else a service reads is cheap enough to stay where it is.
 *
 * Reads only. A reader thread holds a read snapshot and nothing it runs may write; a write here
 * would also be a write on a connection that never sees the web process's transactions.
 */
export const reads = {
    listMedia: mediaRepo.listMedia,
    listMediaIdsPage: mediaRepo.listMediaIdsPage,
    pageKeys: mediaRepo.pageKeys,
    countMedia: mediaRepo.countMedia,
    // Where a bookmark sits now (§14c): a range count over the matching set, when a bookmarked
    // view is opened or a bookmark set.
    sortKeyOf: mediaRepo.sortKeyOf,
    bookmarkPlace: mediaRepo.bookmarkPlace,
    listByIds: mediaRepo.listByIds,
    // The files face cards name (§5f): a page of cards' items, one probe each.
    filesOf: mediaRepo.filesOf,
    orderedRowids: mediaRepo.orderedRowids,
    stillMatching: mediaRepo.stillMatching,
    facetCountsForTags: mediaRepo.facetCountsForTags,
    favoriteTagCount: mediaRepo.favoriteTagCount,
    listFacetValues: tagRepo.listFacetValues,
    listClipFacetValues: tagRepo.listClipFacetValues,
    tagsForMediaIds: tagRepo.listForMediaIds,
    // The Clips, Stills and All tabs' own half, walked whole for every page and count. It ran
    // inline at the head of plans that were otherwise off the thread: 1.6 s on the main thread
    // for 175 captures on a cold NAS (2026-11-28, `[stall]`).
    smallKeys: libraryRepo.smallKeys,
    // The home page's shelves (`homeService`): the deck a shuffled shelf draws from, the shuffle
    // that renews it, and the rows behind recently viewed.
    homeDeck: homeDeckRepo.find,
    shuffledIds: mediaRepo.shuffledIds,
    // The jumbotron's still, the wall's stills, and which of the films the reels might deal have
    // frames to show (§14).
    drawCapture: artifactRepo.drawCapture,
    drawCaptures: artifactRepo.drawCaptures,
    showableCaptures: artifactRepo.showableCaptures,
    spriteTracks: artifactRepo.spriteTracksFor,
    // The pour (§14j), dealt when asked for: its lenses' walks of a kind of tag in the room, of
    // who shares videos with whom, and of the strangers among the faces.
    lovedColdTags: pourRepo.lovedColdTags,
    pairings: pourRepo.pairings,
    strangers: pourRepo.strangers,
    listRecentlyViewed: mediaRepo.listRecentlyViewed,
    // Tags (`tagService`): a tag box's suggestions and search, the pictures beside them, and a
    // tag's page. Each is a handful of indexed rows, and each was 0.5-1.6 s of the web's thread
    // on a cold NAS -- right after a tag was added, when every tag list refetches (2026-11-28).
    listTagsByKind: tagRepo.listByKind,
    searchTagsByKind: tagRepo.searchByKind,
    tagPictures: tagPictureRepo.effectiveFor,
    tagCarrierPictures: tagPictureRepo.carrierPictures,
    // The three prints at the top of a tag's page (§6 "A tag's prints").
    printPicks: tagPrintRepo.picks,
    printOthers: tagPrintRepo.others,
    printFacedItems: tagPrintRepo.facedItems,
    printFaces: tagPrintRepo.facesOn,
    printCarriers: tagPrintRepo.carriers,
    printReadyItems: printFrameRepo.readyItems,
    printReady: printFrameRepo.readyFor,
    performerCounts: tagPrintRepo.performerCounts,
    findTagPicture: tagPictureRepo.find,
    capturesByIds: artifactRepo.capturesByIds,
    findTag: tagRepo.findById,
    tagAliases: tagRepo.aliasesByTag,
    tagLinks: tagLinkRepo.linksByTag,
    // Keywords on performers and sources (§6): a page's own, and who a keyword is on.
    keywordsCarriedBy: tagKeywordRepo.carriedBy,
    tagsDescribedBy: tagKeywordRepo.describedBy,
    describedCounts: tagKeywordRepo.describedCounts,
    // Who has a keyword on them or on their items: the lists' figures, column and filter.
    keywordReachOf: keywordReachRepo.reachOf,
    reachableKeywords: keywordReachRepo.reachable,
    rowKeywords: keywordReachRepo.keywordsOf,
    tagCountByKind: tagRepo.countByKind,
    // A tag's ratings histogram and the room's behind it, on its page and its peek card.
    tagRatingCounts: tagRepo.ratingCounts,
    roomRatingCounts: tagRepo.roomRatingCounts,
    sampleMediaIdsByTag: tagRepo.sampleMediaIdsByTag,
    samplePhotoIdsOfTag: tagRepo.samplePhotoIdsOfTag,
    // The Tags screen's pages (`browseTags`): each tag's counts by kind, 0.4-2.5 s of the web's
    // thread on a cold NAS, every page (2026-12-02, `[stall]`).
    browseTags: tagRepo.browseTags,
    isFavoriteTag: userTagRepo.isFavorite,
    favoriteTags: userTagRepo.favoriteTags,
    recentTagPicks: userTagRepo.recentPicks,
    // A face search's matches (`faceSearchService`): 150 items, their shown faces and their
    // people, 5.3 s of the web's thread on a cold NAS (2026-11-28).
    findFaceSearch: faceSearchRepo.find,
    shownFacesAt: faceRepo.shownFacesAt,
    // The faces a performer's picture is chosen from (`faceService`): every one of theirs is read
    // to be sorted, 5.6-6.8 s of the web's thread on a cold NAS (2026-12-28, `[stall]`).
    everyFaceOf: faceRepo.everyFaceOf,
    appearanceFaces: appearanceRepo.appearanceFaces,
    // The playlists page (`playlistService`): the lists, a sample of each and their faces. The
    // faces' hydration was 622 ms of the web's thread on a cold NAS (2026-11-28, `[stall]`).
    playlistsVisibleTo: playlistRepo.listVisibleTo,
    playlistSample: playlistRepo.sampleItemIds,
    collectionPins: collectionPinRepo.pinsFor,
    collectionBookmarks: collectionBookmarkRepo.bookmarksFor,
    // Find and leap (`lookService.findMatches`): who is tagged, which of the best matches this
    // viewer may see, a slice at a time, then the copies of what is shown and the tiles. One such
    // question was up to 0.9 s of the web's thread cold on the NAS (2026-11-29, `[stall]`).
    matchingIds: mediaRepo.matchingIds,
    tagsForMedia: tagRepo.listForMedia,
    dupeGroupsContaining: dupeRepo.groupsContaining,
    dupeMembersOf: dupeRepo.membersOf,
    // An item opening in the viewer (`itemReadAhead`): its row, stages, attributes, findings,
    // clips and people, read here first so the page's own reads find them in memory. 0.3-2 s of
    // the web's thread on a cold NAS each time one opened (2026-12-01, `[stall]`).
    mediaDetail: mediaRepo.findDetail,
    mediaStages: stageRepo.listForMedia,
    mediaAttributes: mediaAttributeRepo.listForMedia,
    mediaText: mediaTextRepo.listForMedia,
    clipsForMedia: clipRepo.listForMedia,
    itemPeople: appearanceRepo.itemPeople,
    newPeopleOnItem: appearanceRepo.newPeopleOnItem,
    artifactsForMedia: artifactRepo.listForMedia,
    activeCopies: dupeRepo.activeCopies,
    reviewMarks: reviewPassRepo.marksFor,
    clipsAtRisk: reelRepo.clipsAtRiskFor,
    firstFaceAt: faceRepo.firstFaceAt,
    // New names (`nameProposalService`): everything read on screen that could hold a handle, and
    // who is on those items. ~5,800 pages, 32 s of the web's thread on a cold NAS (2026-12-28).
    handleFindings: nameProposalRepo.handleFindings,
    tagsOnFindings: nameProposalRepo.tagsOnFindings,
    // The admin's processing view (`getProcessingStatus`), polled every couple of seconds while
    // work runs: ~120 pages cold, 0.5-1.7 s of the web's thread on the NAS (2026-12-02).
    currentScanRun: scanRepo.currentRun,
    queueSummary: jobRepo.queueSummary,
    countProcessable: mediaRepo.countProcessable,
    stageSummary: stageRepo.summary,
    // The health check (`/api/health`), every 30 s.
    migrationCount: healthRepo.migrationCount,
    // Where the hot tables sit in the file (`warmUp.ts`), which reads every page of them to say.
    pagesOf: pageRepo.pagesOf,
};

export type Reads = typeof reads;
export type ReadName = keyof Reads;

/** One statement a plan asks for, by name. */
export interface ReadRequest {
    name: ReadName;
    args: unknown[];
}

/**
 * A plan waiting on work another plan has in hand, rather than doing it again (`join`).
 */
export interface JoinRequest {
    join: Promise<unknown>;
}

/** What a plan can ask its driver for: a statement, or to wait on another plan's result. */
export type PlanRequest = ReadRequest | JoinRequest;

/**
 * A service's reads, written once and run either here or on a reader thread.
 *
 * A generator that yields each statement it needs and is handed back the rows. Which thread runs
 * the statement is the driver's business: `runNow` calls it on this connection, inside whatever
 * snapshot the caller holds, and `runOffThread` sends it to a reader. Everything between two
 * reads -- caches, authorization, signing URLs -- runs in the caller's process either way, which
 * is what lets a service keep its in-memory state while its statements move.
 */
export type ReadPlan<T> = Generator<PlanRequest, T, unknown>;

/**
 * Asks for one statement: `const rows = yield* read("listMedia", query, ...)`.
 *
 * The one cast in the arrangement lives here. A generator's `yield` expression cannot be typed
 * per call, so the value handed back is asserted to be what the named function returns -- which
 * both drivers guarantee, since each obtains it by calling exactly that function.
 */
export function* read<K extends ReadName>(
    name: K,
    ...args: Parameters<Reads[K]>
): Generator<PlanRequest, ReturnType<Reads[K]>, unknown> {
    return (yield { name, args }) as ReturnType<Reads[K]>;
}

/**
 * Waits for what another plan is already reading: `const shared = yield* join(taking)`.
 *
 * For a result several requests ask for at once -- the grid, its count and the other kind's
 * count all want the same kept order the moment a filter is opened (§20 "One take, however many
 * ask") -- so the first plan reads it and the rest wait for that rather than reading it again.
 *
 * `undefined` means the driver could not wait: `runNow` is synchronous, and a promise cannot be
 * waited on inside a synchronous call, so it answers at once and the plan does the work itself.
 * `runOffThread` waits, without holding a reader while it does. The promise must not reject;
 * one that can fail should settle with `undefined` instead, which reads the same way.
 *
 * **Join before the plan's first statement.** A plan's reader is leased at its first read and
 * held to its end, so a plan that read and then waited would hold a reader the work it waits on
 * may need -- with two readers, two such plans would wait for each other for good.
 */
export function* join<T>(waiting: Promise<T>): Generator<PlanRequest, T | undefined, unknown> {
    return (yield { join: waiting }) as T | undefined;
}

/** Whether a plan's request is a wait on another plan rather than a statement. */
export const isJoin = (request: PlanRequest): request is JoinRequest => "join" in request;

/** Runs one named read on this thread's connection. The reader thread calls it too. */
export const runRead = (request: ReadRequest): unknown =>
    (reads[request.name] as (...args: unknown[]) => unknown)(...request.args);

/**
 * Runs a plan here, synchronously.
 *
 * For callers that must stay synchronous -- inside a snapshot of their own, or inside a cache's
 * compute -- and for every test. Exactly what the code did before plans existed.
 */
export const runNow = <T>(plan: ReadPlan<T>): T => {
    let step = plan.next();

    while (!step.done) {
        let value: unknown;

        if (isJoin(step.value)) {
            // Nothing can be waited on here; the plan does the work itself (`join`).
            step = plan.next(undefined);
            continue;
        }

        try {
            value = runRead(step.value);
        } catch (error) {
            // Into the plan, as `runOffThread` does, so a plan behaves the same under either.
            step = plan.throw(error);
            continue;
        }

        step = plan.next(value);
    }

    return step.value;
};
