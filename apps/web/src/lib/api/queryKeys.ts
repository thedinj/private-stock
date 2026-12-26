import type {
    DescribedKind,
    NameProposalList,
    PerformerPeopleQuery,
    ReviewMedia,
    SamePersonList,
    SuggestionView,
} from "@private-stock/core";

/**
 * Every TanStack Query cache key, declared once.
 *
 * **Query keys are an exact vocabulary.** `invalidateQueries({ queryKey: K })` refreshes a
 * query only when `K` is a *prefix* of that query's key, compared element by element. A key
 * that is hand-written at two call sites and spelled differently at one of them does not
 * fail — it silently refreshes nothing, and the symptom arrives later as data that is simply
 * out of date. Built through this object, a mistake is a compile error instead.
 *
 * This is not borrowed caution. Two bugs of exactly that shape were already here:
 *
 *  - Adding, enabling or renaming a library invalidated `["admin", "scan"]` — the table on
 *    the administration page — and never `["library", "roots"]`, which is what the sidebar,
 *    the room and the cellar read. A library did not appear until the page was reloaded,
 *    which reads as the library not having been added.
 *  - The viewer and the grid page the same list, and their keys were kept identical by a
 *    comment in each file saying so. They agreed; nothing made them agree.
 *
 * The convention is `../basket-bot`'s (`apps/mobile/src/db/queryKeys.ts`), which arrived at
 * it after stale-data bugs became its most-churned file. `docs/CACHE_KEYS.md` here is the
 * registry: what each cache holds and which mutations must reach it.
 *
 * **Builders that take an argument also expose the broader prefix** (`media.all()`,
 * `media.list()`), so a mutation can invalidate a whole namespace deliberately rather than
 * by relying on a key's first element happening to be right.
 *
 * Keys are plain arrays rather than `readonly`, so they stay assignable to TanStack's
 * `QueryKey` and to the `PageQuery` shape the viewer builds.
 */

/** A filter, already serialised. The *string* is the identity — never a `URLSearchParams`. */
type FilterParams = string;

export const queryKeys = {
    // --- Administration ---
    admin: {
        /** Libraries, their counts and whether a scan is running. The admin page's table. */
        scan: () => ["admin", "scan"],
        settings: () => ["admin", "settings"],
        /** Whether processing is paused by hand, alone. Under `settings()`, so a save reaches it. */
        pause: () => ["admin", "settings", "pause"],
        processing: () => ["admin", "processing"],
        /**
         * Standing failures, a cursor's worth of pages per kind filter (§13c). Under
         * `processing()` so everything that causes work -- and so may settle a failure --
         * reaches it through `invalidateProcessing`.
         */
        failedJobs: (kind: string) => ["admin", "processing", "failed", kind],
        /** The transcode queue's depth (§8), under `processing()` for the same reason. */
        transcodeQueue: () => ["admin", "processing", "transcode"],
        /** The playback check's test set (§8): unplayable videos by kind, with samples. */
        playbackCheck: () => ["admin", "playbackCheck"],
        /**
         * Files the probe cannot read (§10g), one cache per tab under one prefix.
         *
         * Trashing, restoring and purging all move rows between the tabs or off both, so every
         * such stroke reaches `unreadable()` through `invalidateListable`.
         */
        unreadable: () => ["admin", "unreadable"],
        unreadablePage: (tab: string) => ["admin", "unreadable", tab],
        /**
         * Who can reach the library, and the invitations that let them (§12c).
         *
         * Two caches under one prefix because they move together: using an invitation creates
         * an account, so the accounts table and the invitations table are never separately
         * stale. `access()` is the prefix a mutation invalidates to reach both.
         */
        access: () => ["admin", "access"],
        users: () => ["admin", "access", "users"],
        invitations: () => ["admin", "access", "invitations"],
    },

    // --- Your own account ---
    account: {
        /** Whether the account has a screen-lock PIN (§12c). */
        pin: () => ["account", "pin"],
    },

    /** The rooms an administrator has left on (§21 "Turning a room off"). The household's. */
    rooms: () => ["rooms"],

    /** This room's search engines for a tag (§6 "Searching the web for a tag"). */
    webSearches: () => ["webSearches"],

    // --- The library, as a reader sees it ---
    library: {
        /** Enabled roots, ordered by name: the sidebar, the room and the cellar's switcher. */
        roots: () => ["library", "roots"],
        stats: () => ["library", "stats"],
    },

    /**
     * The directory picker, which is about the filesystem rather than about a library.
     *
     * Its literals are hyphenated and top-level (`["library-browse", …]`) rather than nested
     * under `library`, and they stay that way: a key's value is its identity, and renaming
     * one during a refactor is how the caches it was supposed to join quietly separate.
     */
    paths: {
        /** Undefined is the root listing, and is part of the key rather than a special case. */
        browse: (directory: string | undefined) => ["library-browse", directory],
        inspect: (directory: string, excludeId: string | undefined) => [
            "library-inspect",
            directory,
            excludeId,
        ],
    },

    // --- Media ---
    media: {
        /**
         * Every media cache: detail, pages, counts and facets.
         *
         * The broad stroke, and it is the right one after a rating or a tag: those are
         * membership tests as well as properties, so the page an item belongs on can change.
         * `invalidateQueries` refetches only *mounted* queries and marks the rest stale, so
         * this costs one refetch rather than one per cached page.
         */
        all: () => ["media"],
        /**
         * Clearing out (§10j): every pile page and performer preview. Under `media`, because a
         * rating, a favourite, a tag or a trash anywhere changes what a pile holds, and every one
         * of those already reaches `media.all()`.
         */
        clearOut: () => ["media", "clearOut"],
        /** The piles' figures, by the switches the page has on. */
        clearOutPile: (params: string) => ["media", "clearOut", "pile", params],
        /** A performer's items as the nuke dialog lays them out. */
        nukePreview: (tagId: string) => ["media", "clearOut", "performer", tagId],
        detail: (mediaId: string) => ["media", mediaId],
        /**
         * People in this item (§5f): under the item's detail, so whatever refreshes the item —
         * a tag edit above all — refreshes who is said to be in it.
         */
        people: (mediaId: string) => ["media", mediaId, "people"],
        transcode: (mediaId: string) => ["media", mediaId, "transcode"],
        /** Its other copies, for the delete confirmation (§10d). Under the detail, so the
            `media.all()` every trash invalidates reaches it. */
        copies: (mediaId: string) => ["media", mediaId, "copies"],
        /** Every page of every filter. */
        list: () => ["media", "list"],
        /**
         * One page of one filter — shared by the grid and by the viewer's prefetch, which is
         * the point: they are the same request, so they must be the same cache entry.
         */
        page: (filter: FilterParams, page: number) => ["media", "list", filter, page],
        /**
         * One page of one filter as ids alone — the viewer's walk through the set (§14b).
         *
         * Not under `list()`: the live feed patches every entry there as a page of tiles, and
         * this is a different shape. Under `media.all()`, so a rating or a vocabulary change
         * reaches it like any other page.
         */
        idsPage: (filter: FilterParams, page: number) => ["media", "ids", filter, page],
        /** Every up-next lookup, for reading back the tiles they already hold. */
        lookups: () => ["media", "lookup"],
        /** A few items by id, as tiles — the viewer's up-next strip. `ids` comma-joined. */
        lookup: (ids: string) => ["media", "lookup", ids],
        /**
         * The rings around one moment (§5e "The jump and the neighbourhood"), in one mode. Under
         * `media.all()`, so a rating or a tag edit reaches the pips and the tag matches.
         */
        neighbourhood: (id: string, atMs: number | null, mode: string) => [
            "media",
            "neighbourhood",
            id,
            atMs,
            mode,
        ],
        count: (filter: FilterParams) => ["media", "count", filter],
        /**
         * The Clips, Stills and All tabs (§14e "What a kind is"): `/api/library`.
         *
         * Under `media.all()`, so a rating, a tag or a trashed item reaches them like any page;
         * the clip and still mutations invalidate `libraryAll()` beside their own prefixes.
         */
        libraryAll: () => ["media", "library"],
        libraryPage: (filter: FilterParams, page: number) => ["media", "library", filter, page],
        libraryCount: (filter: FilterParams) => ["media", "library", "count", filter],
        /** A Clips or Stills tab played from the top: its first reel's worth, in one answer. */
        libraryClipRun: (filter: FilterParams) => ["media", "library", "clipRun", filter],
        libraryStillRun: (filter: FilterParams) => ["media", "library", "stillRun", filter],
        facets: () => ["media", "facets"],
        /**
         * The filter panel's tags. Not keyed by the filter: the numbers are library-wide (§20
         * "Facets without counts"), so the key is only the filter's tag ids, plus an expanded
         * facet and its search in a section's find box (`FacetFind`).
         */
        facetsFor: (params: string) => ["media", "facets", params],
    },

    tags: {
        /**
         * Everything about the vocabulary, for the one stroke a tag edit needs.
         *
         * A rename, a merge, a delete and a scope change each move the suggestion lists, the
         * browse lists and the batch history at once, and there was no prefix that reached
         * them -- `byKind` was the only key, so `["tags"]` was not expressible through the
         * factory at all and a mutation could only invalidate the one facet it happened to
         * know about.
         */
        all: () => ["tags"],
        // A facet's names, yours and the library's together (§6 "One keyword box").
        byKind: (kind: string) => ["tags", "facet", kind],
        /**
         * What a tag box is offered for what was typed (§5b "One rule for names").
         *
         * Under `byKind`'s key, so everything that refreshes a facet's suggestions -- a removal
         * that may retire a tag, a vocabulary change -- reaches what was typed into its box too.
         */
        search: (kind: string, typed: string, on?: DescribedKind) => [
            "tags",
            "facet",
            kind,
            "search",
            typed,
            // Which kind of tag is being described: its own keywords come first (§6).
            on ?? null,
        ],
        /**
         * Keywords on performers and sources (§6): those on any of a kind, for the filters. Under
         * `tags`, so every vocabulary change reaches them.
         */
        keywordsInUse: (kind: DescribedKind) => ["tags", "keywordsInUse", kind],
        /**
         * The tags this viewer has honored (§6 "Honors"), which every heart looks itself up in.
         * Under `tags`, so a merge, a delete or a move to another facet reaches it.
         */
        honored: () => ["tags", "honored"],
        /** Every reachable list, for the edits to one item that move them. */
        keywordsReachableAll: () => ["tags", "keywordsReachable"],
        /** Those any of a kind has on them or on their items, for the Tags lists' filter (§6). */
        keywordsReachable: (kind: DescribedKind) => ["tags", "keywordsReachable", kind],
        /** The keywords a selection of performers or sources carries; ids sorted and joined. */
        keywordsCarried: (tagIds: string) => ["tags", "keywordsCarried", tagIds],
        /**
         * What the any-tag box is offered for what was typed (§14 "Hotkeys", `e`): every facet's
         * box searched at once. Under `tags.all()`, so whatever refreshes the vocabulary reaches it.
         */
        searchAll: (typed: string) => ["tags", "searchAll", typed],
        /**
         * What a ticked selection carries, keyed by the ids themselves.
         *
         * Under `tags` rather than `media` so a vocabulary change reaches it: a rename moves
         * the names in this list, and `invalidateVocabulary` is the one stroke that says so.
         * The caller sorts the ids before joining them, so re-ticking the same set in a
         * different order is a cache hit rather than a second count.
         */
        selection: (mediaIds: string) => ["tags", "selection", mediaIds],
        /** Every selection's tags: what one item's tag edit can move. */
        selectionAll: () => ["tags", "selection"],
        /**
         * What a filter's tag ids are called, keyed by the ids, sorted and comma-joined. Under
         * `tags` so a rename reaches it through `invalidateVocabulary`.
         */
        names: (tagIds: string) => ["tags", "names", tagIds],
        /**
         * One person, two tags (§5f): every list. Under `tags` so a
         * merge or a delete -- which takes the pair with the tag -- reaches them through
         * `invalidateVocabulary`.
         */
        samePerson: () => ["tags", "samePerson"],
        /** One list of them: Waiting, Later or Different; everybody's pairs, or one performer's. */
        samePersonOf: (list: SamePersonList, tagId?: string) => [
            "tags",
            "samePerson",
            "list",
            list,
            tagId ?? null,
        ],
        /**
         * Whether the names are still being matched against the library, asked by Find untagged
         * (§5d "Still matching"). Under `tags` so coining a name -- which queues the match --
         * asks again through `invalidateVocabulary`.
         */
        matching: (tagId: string) => ["tags", "matching", tagId],
        /** One facet searched by name: the merge dialogue's targets. */
        list: (params: string) => ["tags", "list", params],
        /** Every such search, whose counts one item's tag edit moves. */
        listAll: () => ["tags", "list"],
        /** How many items carry any of the tags ticked in a Tags table; ids sorted and joined. */
        selectionItems: (tagIds: string) => ["tags", "selectionItems", tagIds],
        /** What moving a tag out of `scope` would do: its publish or make-private confirmation. */
        movePreview: (tagId: string, scope: string) => ["tags", "movePreview", tagId, scope],
        /** Every such count: what one item's tag edit can move. */
        selectionItemsAll: () => ["tags", "selectionItems"],
        /** Bulk applies this viewer may withdraw. */
        batches: () => ["tags", "batches"],
        /** Every browse list at once: a favourite moves a row in and out of the filtered ones. */
        browseAll: () => ["tags", "browse"],
        /**
         * A browse page's infinite list: one facet, searched, filtered and sorted, with the
         * seed that picked its filmstrips. Under `tags` so every vocabulary change and every
         * tagging reaches it -- a count or a strip moves with either.
         */
        browse: (kind: string, params: string) => ["tags", "browse", kind, params],
        /** One tag's page. The seed is part of it: it chose the picture and the shuffled shelf. */
        profile: (tagId: string, seed: number) => ["tags", "profile", tagId, seed],
        /** One tag's page under every seed, for a change that does not depend on the picture. */
        profileOf: (tagId: string) => ["tags", "profile", tagId],
        /** Every tag's page: a rating moves their histograms and "Top rated" shelves. */
        profileAll: () => ["tags", "profile"],
        /**
         * The card over a tag's name (§6 "A tag's peek card"). The seed chose the strip's top-up.
         * Under `tags`, so every vocabulary change and tagging reaches it; its own prefix, not
         * `profileOf`, whose entries the favourite write-in patches as a `TagProfile`.
         */
        peek: (tagId: string, seed: number) => ["tags", "peek", tagId, seed],
        /** One tag's card under every seed, for the favourite write-in. */
        peekOf: (tagId: string) => ["tags", "peek", tagId],
        /** Every card: a rating moves their histograms and strips. */
        peekAll: () => ["tags", "peek"],
        /**
         * Every "appears with" section, for the strokes that change what can be listed at all:
         * a trashed item leaves its companions' counts and strips (`invalidateListable`).
         */
        companionsAll: () => ["tags", "companions"],
        /**
         * One tag's "appears with", asked for after its page has drawn. The seed chose the
         * strips. Not under `profileOf`: the favourite write-in patches every entry there as a
         * `TagProfile`, and this is a different shape. Under `tags`, so every vocabulary change
         * and every tagging reaches it -- a name, a count or a strip moves with either.
         */
        companions: (tagId: string, seed: number) => ["tags", "companions", tagId, seed],
        /** Every tag's prints: a trashed item, or a tagging, changes what they may show. */
        printsAll: () => ["tags", "prints"],
        /**
         * The three prints at the top of one tag's page (§6 "A tag's prints"). Their own seed, so
         * new prints leave the shelves alone, and their own prefix, as `companions` has.
         */
        prints: (tagId: string, seed: number) => ["tags", "prints", tagId, seed],
        /**
         * Prefix over a library performer's face caches — their picture's confirmed faces — for
         * whatever moves their faces to reach (§5f).
         */
        faces: (tagId: string) => ["tags", "faces", tagId],
        /**
         * Every face confirmed as a performer, every page loaded: what their picture is chosen
         * from (§6). Under `faces(tagId)`, so whatever moves their faces moves this.
         */
        confirmedFaces: (tagId: string) => ["tags", "faces", tagId, "confirmed"],
        /**
         * Their face from a few of their items, for "Look" beside one that may be them (§5f).
         * Under `faces(tagId)`; one entry a performer, so a page of their cards asks once.
         */
        faceComparison: (tagId: string) => ["tags", "faces", tagId, "comparison"],
        /**
         * "Would tag" (§5f). Under `tags`, so every tagging and vocabulary change reaches it. Not
         * Suggestions, New people or a performer's Faces tab, which hold still: `faceReview`.
         */
        faceReviewAll: () => ["tags", "faceReview"],
        /** "Would tag" (§5f "Tagging by itself"): one state of it, in a visit's random order. */
        autoTags: (state: string, seed: number) => ["tags", "faceReview", "auto", state, seed],
    },

    /**
     * Review › Faces' lists (§5f "A list that holds still"). **Not under `tags`**: a list is made
     * once a visit and only ever changes when somebody asks — a decision settles its own row in
     * place, and no tag edit anywhere re-reads or re-sorts it under the person working through it.
     */
    /**
     * History (§5f "Decisions you can take back"): face decisions newest first, everybody's or by
     * who made them, and of one performer if given. Its own root: decisions are made everywhere,
     * so it is asked for again whenever it is opened rather than reached by each of them.
     */
    faceHistory: {
        all: () => ["faceHistory"],
        list: (
            actor: "all" | "user" | "app",
            tagId: string | null,
            names: "without" | "only" = "without"
        ) => ["faceHistory", actor, tagId, names],
    },

    /**
     * Who is this? (§5f): one search of the library's faces from a frame, and the items most like
     * each face on it. Its own root, reached by nothing: a search is a snapshot of one moment, and
     * a new press is a new search.
     */
    faceSearch: {
        detail: (id: string) => ["faceSearch", id],
        matches: (id: string, index: number) => ["faceSearch", id, "matches", index],
        /**
         * Where else a person opened in New people is seen (§5f "Elsewhere"): the search started
         * for them, once a visit. Its own root's child, reached by nothing.
         */
        elsewhere: (personId: string, visit: number) => [
            "faceSearch",
            "elsewhere",
            personId,
            visit,
        ],
    },

    /**
     * The frames a video's face may really be, and the one its sprite tile looks like (§9 "What a
     * tile shows"). Its own root, reached by nothing: it is read from the file and the sheets,
     * which no mutation here changes.
     */
    faceMoments: (mediaId: string, atMs: number) => ["faceMoments", mediaId, atMs],

    faceReview: {
        /**
         * Suggestions' performers, with how many each (§5f "Suggestions"). Asked for again whenever
         * it is shown: a decision on a performer's page changes their count.
         */
        suggestionPeople: (media: ReviewMedia, view: SuggestionView) => [
            "faceReview",
            "suggestionPeople",
            media,
            view,
        ],
        /**
         * One section of a performer's Faces tab (§5f "Their faces"), every page loaded; holds
         * still until a new `visit`.
         */
        performerPeople: (
            tagId: string,
            section: PerformerPeopleQuery["section"],
            all: boolean,
            visit: number
        ) => ["faceReview", "performerPeople", tagId, section, all, visit],
        /** New people (§5f), every page loaded; holds still until a new `visit`. */
        newPeople: (visit: number) => ["faceReview", "newPeople", visit],
        /** One new person, opened from the list of `visit`; holds still with it. */
        newPerson: (id: string, visit: number) => ["faceReview", "newPerson", id, visit],
        /** People set aside (§5f "New people"), every page loaded; holds still until a new `visit`. */
        setAside: (visit: number) => ["faceReview", "setAside", visit],
        /** One performer's suggestions, every page loaded; holds still until a new `visit`. */
        suggestions: (tagId: string, media: ReviewMedia, view: SuggestionView, visit: number) => [
            "faceReview",
            "suggestions",
            tagId,
            media,
            view,
            visit,
        ],
    },

    // --- Collections ---
    playlists: {
        all: () => ["playlists"],
        detail: (playlistId: string) => ["playlists", playlistId],
        /** A page of a playlist's items. `seed` is part of the identity: it is the shuffle. */
        itemsPage: (playlistId: string, page: number, seed: number | null) => [
            "playlists",
            playlistId,
            "items",
            page,
            seed,
        ],
    },
    /**
     * Reels (§14d). An index that is paged and sorted, so the list key carries its query.
     *
     * `items` has no page in it, unlike a playlist's: a reel is read whole, because it is played
     * in one pass and the player must never ask a second question part way through.
     */
    reels: {
        all: () => ["reels"],
        list: (params: FilterParams, page: number) => ["reels", "list", params, page],
        detail: (reelId: string) => ["reels", reelId],
        items: (reelId: string) => ["reels", reelId, "items"],
        /**
         * What exporting these reels (one or a cart of them) would produce. Under the reel prefix,
         * so every edit to any reel -- a retime included -- refreshes the preview.
         */
        exportPreview: (reelIds: string[]) => ["reels", "export", ...reelIds],
    },
    /**
     * The clip browser only.
     *
     * An item's own clips ride `media.detail(id)`, as its frames do, so there is no second cache
     * holding the same rows and nothing to keep in step with it.
     */
    clips: {
        all: () => ["clips"],
        /** One clip and the reels holding it, read by the retime and discard dialogues. */
        detail: (clipId: string) => ["clips", clipId],
        /** One clip as the clip page plays it when it is not in its run (`/api/clips/:id/play`). */
        play: (clipId: string) => ["clips", clipId, "play"],
        labels: () => ["clips", "labels"],
        /** What ticked clips carry, for the untag dialogue; keyed by the sorted ids. */
        selection: (clipIds: string) => ["clips", "selection", clipIds],
    },
    savedFilters: () => ["filters"],
    /**
     * This viewer's bookmark in one saved view or playlist, with the page holding it now (§14c
     * "A bookmark"). Its own prefix, not under the collection's: the place moves when items are
     * tagged out of a view, and tag edits do not reach `filters`.
     */
    bookmarks: {
        all: () => ["bookmarks"],
        of: (kind: "filter" | "playlist", collectionId: string) => [
            "bookmarks",
            kind,
            collectionId,
        ],
    },
    /**
     * Your review passes (§14d): the request's room's for the viewer, the selection bar and the
     * filter panel, every room's for the Account page. Both under `all()`, which every pass
     * edit and every mark reaches -- a mark moves a pass's count.
     */
    /**
     * Your Insights for this room (§14i): the snapshot, narrowed and with its pictures. A heart
     * or a put-away entry reaches it; ratings do not, since the figures wait for the next pass.
     */
    insights: () => ["insights"],
    /** What names would tag by themselves now in this room, and whether they do (§5d). */
    nameAutoTag: () => ["nameAutoTag"],
    reviewPasses: {
        all: () => ["reviewPasses"],
        here: () => ["reviewPasses", "here"],
        everywhere: () => ["reviewPasses", "everywhere"],
    },
    /**
     * One saved view's face (§14c). Under `filters` so every edit to a view -- which
     * invalidates the list -- redraws the faces too, a changed query included.
     */
    savedFilterCovers: (filterId: string) => ["filters", "covers", filterId],
    home: () => ["home"],
    /** The room's jumbotron. Under `home()`, so everything that refreshes the shelves reaches it. */
    homeHero: () => ["home", "hero"],
    /**
     * The pour (§14j), on the room: `of(null)` is this evening's. Under `all()`, which a rating, a
     * heart and a deletion reach -- the pour fades what the evening has reached.
     */
    pour: {
        all: () => ["pour"],
        of: (id: string | null) => ["pour", id ?? "tonight"],
    },
    /** Which build the server is running — compared with the page's own (`useBuildCheck`). */
    build: () => ["build"],

    // --- Housekeeping ---
    /**
     * OCR (§5d). `all()` is what every review action reaches: correcting one string can move
     * findings between strings and change which items each names, and an accept tags items in
     * every list at once, so nothing narrower is safe.
     */
    ocr: {
        all: () => ["ocr"],
        /**
         * Items whose text names somebody nobody has decided about, newest first: every choice
         * of the kind control, for what a decision reaches.
         */
        queue: () => ["ocr", "queue"],
        /** The queue under one choice of the kind control: what To tag shows. */
        queueOf: (media: ReviewMedia) => ["ocr", "queue", media],
        /** Tags accepted pairs applied by themselves, newest first. */
        ruleTags: () => ["ocr", "ruleTags"],
        /** Strings with a decided pair: the Rules list (§5d). */
        matches: (params: FilterParams) => ["ocr", "matches", params],
        /** The items one matched string was read on, with the candidate tags each carries. */
        matchItems: (textNorm: string, params: FilterParams) => [
            "ocr",
            "matchItems",
            textNorm,
            params,
        ],
        counts: () => ["ocr", "counts"],
        /** Every string that names one performer or source, with its corrections (§5d). */
        readOn: (tagId: string) => ["ocr", "readOn", tagId],
        /** Every tag's "Read on screen": what a change to text or tags from one of them reaches. */
        readOnAll: () => ["ocr", "readOn"],
        /** Accept corrections whose reading as it was names somebody now (§5d). */
        rechecks: () => ["ocr", "rechecks"],
        /** New names, every list (§5d "New names"): what a decision about one reaches. */
        newNames: () => ["ocr", "newNames"],
        /** One list of New names: Waiting, Later, Not a name or Added. */
        newNamesOf: (list: NameProposalList) => ["ocr", "newNames", list],
        /** How OCR reads, and how much of the library predates the current settings. */
        settings: () => ["ocr", "settings"],
        /** Whether the desktop helper has a key, and what it last did (§5d). */
        desktop: () => ["ocr", "desktop"],
        /** The test bench: the nominated videos and their latest comparison. */
        bench: () => ["ocr", "bench"],
        /** The latest tuning run, polled while it goes. */
        tune: () => ["ocr", "tune"],
        /**
         * What a run would read. Keyed to the latest run's state, so a run finishing — which
         * fills the cache — is a different key, and the estimate is asked for again.
         */
        tuneEstimate: (runState: string) => ["ocr", "tuneEstimate", runState],
        /** Every estimate, whatever run it was keyed to: what changing expected text reaches. */
        tuneEstimates: () => ["ocr", "tuneEstimate"],
    },

    dupes: {
        all: () => ["dupes"],
        page: (params: string) => ["dupes", params],
        /** One page of identical groups, routine or needing a look, with the run's summary. */
        identical: (params: string) => ["dupes", "identical", params],
        /** One page of the sortings that kept look-alikes apart, to take back (§10i). */
        apart: (params: string) => ["dupes", "apart", params],
    },
    /**
     * A video's sprite track, parsed into cues (§9). Keyed by the track's URL, which carries a
     * version token, so a rebuilt sprite is a different key and nothing ever invalidates this.
     */
    spriteCues: (vttUrl: string) => ["spriteCues", vttUrl],
    /** Every page of the bin: what restoring, purging and deleting reach. */
    trash: () => ["trash"],
    /** One page of the bin, zero-based. */
    trashPage: (page: number) => ["trash", page],
};
