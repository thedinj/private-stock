import { z } from "zod";

import { mediaKindSchema } from "../domain.js";
import { mentionFields } from "../ocrTagMatch.js";
import { spriteRectSchema } from "./clips.js";
import { mediaListItemSchema } from "./media.js";
import { tagNameSchema } from "./tags.js";

/**
 * What a performer's page says about faces, and what may be said back (§5f "Starting from the
 * performer").
 */

/**
 * A face, cropped out of a picture the browser can already fetch: a sprite sheet for a video,
 * the cover for a photograph. A square around the face, so a row of them lines up.
 */
export const faceCropSchema = z.object({
    url: z.string(),
    rect: spriteRectSchema,
    /** The whole picture the face was found in — the tile, or the cover — for a closer look. */
    frame: spriteRectSchema,
});
export type FaceCrop = z.infer<typeof faceCropSchema>;

/** A face as a list shows it: the crop, and the item and moment it opens. */
export const faceReviewFaceSchema = z.object({
    /** The face itself: what its likeness is asked about by. */
    id: z.string(),
    crop: faceCropSchema,
    mediaId: z.string(),
    kind: z.enum(["video", "image"]),
    atMs: z.number().nullable(),
    /**
     * Where the face is, as fractions of the frame: what a tag's picture is framed around when it
     * is chosen from this face (§6 "A tag's picture").
     */
    box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
});
export type FaceReviewFace = z.infer<typeof faceReviewFaceSchema>;

/**
 * The file an item is, as a face card names it (§5f "A person in a video"): the file name whole,
 * and the folders it sits in, the library's label first. The title can be a scraped one; the file
 * name is often where a performer or a studio is written.
 */
export const itemFileSchema = z.object({
    name: z.string(),
    folders: z.array(z.string()),
});
export type ItemFile = z.infer<typeof itemFileSchema>;

/**
 * Every face confirmed as a performer, a page at a time, largest first: what their picture is
 * chosen from (§6 "A tag's picture"). Every moment, not one an item: the best picture of somebody
 * is often a second look in the same video.
 */
export const confirmedFacesQuerySchema = z.object({
    page: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(96).default(48),
});
export type ConfirmedFacesQuery = z.infer<typeof confirmedFacesQuerySchema>;

export const confirmedFacesPageSchema = z.object({
    faces: z.array(faceReviewFaceSchema),
    hasMore: z.boolean(),
    total: z.number(),
});
export type ConfirmedFacesPage = z.infer<typeof confirmedFacesPageSchema>;

/**
 * The frames a face's moment may really be (§9 "What a tile shows"): a face is found on a sprite
 * tile, and a tile's picture is seldom the frame its time names. Asked of a video's face by its
 * `atMs`.
 */
export const faceMomentsQuerySchema = z.object({
    at: z.coerce.number().int().min(0),
});
export type FaceMomentsQuery = z.infer<typeof faceMomentsQuerySchema>;

export const faceMomentsSchema = z.object({
    /** Earliest first: each frame's time, for `?at=` on the still, and a thumbnail of it. */
    moments: z.array(z.object({ atMs: z.number().int(), thumbUrl: z.string() })),
    /** The one that looks most like the tile the face was found on; null with no tile to ask. */
    matched: z.number().int().nullable(),
});
export type FaceMoments = z.infer<typeof faceMomentsSchema>;

/** "No single face", said of a performer, or taken back (§5f). */
export const noSingleFaceSchema = z.object({ noSingleFace: z.boolean() });
export type NoSingleFace = z.infer<typeof noSingleFaceSchema>;

/**
 * Tagging by itself (§5f "Tagging by itself"): what the rule would tag, to be checked before it
 * tags anything — `proposed`, in a random order so a sample is a fair one — and what was checked.
 */
export const autoTagStateSchema = z.enum(["proposed", "right", "wrong", "applied", "removed"]);
export type AutoTagState = z.infer<typeof autoTagStateSchema>;

export const autoTagQuerySchema = z.object({
    state: autoTagStateSchema.default("proposed"),
    /** The order a visit sees, so a sample is random but pages do not reshuffle under it. */
    seed: z.coerce
        .number()
        .int()
        .min(0)
        .max(2 ** 31)
        .default(0),
    page: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(60).default(24),
});
export type AutoTagQuery = z.infer<typeof autoTagQuerySchema>;

export const autoTagEntrySchema = z.object({
    item: mediaListItemSchema,
    tagId: z.string(),
    name: z.string(),
    /** Their picture, beside the name: who the face is being compared with. */
    pictureUrl: z.string().nullable(),
    /** The face that matched them best, to check it by. */
    face: faceReviewFaceSchema.nullable(),
    /** The same person's other moments in the item, for the closer look. */
    others: z.array(faceReviewFaceSchema),
    score: z.number(),
    strongFaces: z.number(),
    named: z.boolean(),
    state: autoTagStateSchema,
});
export type AutoTagEntry = z.infer<typeof autoTagEntrySchema>;

export const autoTagPageSchema = z.object({
    rows: z.array(autoTagEntrySchema),
    hasMore: z.boolean(),
    total: z.number(),
    /** Every state's count: how much was checked, and how much of it was right. */
    counts: z.object({
        proposed: z.number(),
        right: z.number(),
        wrong: z.number(),
        applied: z.number(),
        removed: z.number(),
    }),
    /**
     * The rule's trial (§5f "Tagging by itself"): how many of its own proposals were checked right
     * and wrong, and how many right with none wrong let it tag by itself.
     */
    trial: z.object({ right: z.number(), wrong: z.number(), needed: z.number() }),
    /** Whether faces tag by themselves, since when — and whether what was taken back stopped it. */
    enabled: z.boolean(),
    since: z.string().nullable(),
    braked: z.boolean(),
});
export type AutoTagPage = z.infer<typeof autoTagPageSchema>;

export const autoTagDecisionSchema = z.object({
    mediaId: z.string().min(1).max(64),
    tagId: z.string().min(1).max(64),
    verdict: z.enum(["right", "wrong"]),
});
export type AutoTagDecision = z.infer<typeof autoTagDecisionSchema>;

/** Letting faces tag by themselves, or stopping them. */
export const autoTagSwitchSchema = z.object({ enabled: z.boolean() });
export type AutoTagSwitch = z.infer<typeof autoTagSwitchSchema>;

/**
 * What names would tag by themselves now, in this room (§5d "Tagging from a name, by itself"):
 * read live for an administrator, beside the switch, so it can be looked over before it is on.
 */
export const nameAutoTagPreviewSchema = z.object({
    enabled: z.boolean(),
    /** Each performer whose name would tag, most items first. */
    performers: z.array(z.object({ tagId: z.string(), name: z.string(), items: z.number() })),
    items: z.number(),
});
export type NameAutoTagPreview = z.infer<typeof nameAutoTagPreviewSchema>;

/**
 * History (§5f "Decisions you can take back"): every face decision, newest first — by a person or
 * by the app tagging by itself — each with what it wrote, and undoable.
 */
export const faceDecisionActorSchema = z.enum(["user", "app"]);
export const faceDecisionVerdictSchema = z.enum(["is", "isNot", "notOnePerson", "later"]);
export type FaceDecisionVerdict = z.infer<typeof faceDecisionVerdictSchema>;

export const faceHistoryQuerySchema = z.object({
    /** Whose decisions: everybody's, the people's, or the app's own. */
    actor: z.enum(["all", "user", "app"]).default("all"),
    /** One performer's decisions only. */
    tagId: z.string().min(1).max(64).optional(),
    /**
     * Faces' History leaves out what names tagged by themselves (surface "byName"), which Review ›
     * Names lists as "Tagged for you"; "only" is that list.
     */
    names: z.enum(["without", "only"]).default("without"),
    /** The page after this decision: its `createdAt` and id, as `next` gave them. */
    before: z.string().min(1).max(120).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(30),
});
export type FaceHistoryQuery = z.infer<typeof faceHistoryQuerySchema>;

export const faceHistoryEntrySchema = z.object({
    id: z.string(),
    actor: faceDecisionActorSchema,
    verdict: faceDecisionVerdictSchema,
    /** Where it was said: "review", "performer", "item", "wouldTag", "untag", "auto", … */
    surface: z.string(),
    /** Who it was about; null for "can't tell" and "not one person", or a performer since deleted. */
    performer: z.object({ id: z.string(), name: z.string() }).nullable(),
    faceCount: z.number(),
    itemCount: z.number(),
    /** A few of the faces it still holds, the largest first. */
    faces: z.array(faceReviewFaceSchema),
    /** Whether it made tags (a batch the undo takes back with it). */
    tagged: z.boolean(),
    createdAt: z.string(),
    undoneAt: z.string().nullable(),
});
export type FaceHistoryEntry = z.infer<typeof faceHistoryEntrySchema>;

export const faceHistoryPageSchema = z.object({
    entries: z.array(faceHistoryEntrySchema),
    /** What to ask for the next page with; null at the end. */
    next: z.string().nullable(),
});
export type FaceHistoryPage = z.infer<typeof faceHistoryPageSchema>;

/**
 * Undo a decision: everything it wrote that still stands is taken back, its tags with it. `wrong`
 * is for the app's own: also "not them" on those items, so it never tags them again, and counted
 * against tagging by itself.
 */
export const faceUndoSchema = z.object({ wrong: z.boolean().default(false) });
export type FaceUndo = z.infer<typeof faceUndoSchema>;

/**
 * Suggestions (§5f "Suggestions"): people in items — one person in one item, an appearance — that
 * look clearly like a performer, by performer. What replaces Matches.
 */
/** Suggestions still asked about, or those set aside as unsure. */
export const suggestionViewSchema = z.enum(["toReview", "setAside"]);
export type SuggestionView = z.infer<typeof suggestionViewSchema>;

export const suggestionPerformersQuerySchema = z.object({
    media: mediaKindSchema.optional(),
    view: suggestionViewSchema.default("toReview"),
});
export type SuggestionPerformersQuery = z.infer<typeof suggestionPerformersQuerySchema>;

export const suggestionPerformersSchema = z.object({
    performers: z.array(
        z.object({
            tagId: z.string(),
            name: z.string(),
            pictureUrl: z.string().nullable(),
            count: z.number(),
        })
    ),
});
export type SuggestionPerformers = z.infer<typeof suggestionPerformersSchema>;

export const suggestionsQuerySchema = z.object({
    tagId: z.string().min(1).max(64),
    media: mediaKindSchema.optional(),
    view: suggestionViewSchema.default("toReview"),
    /** The page after this suggestion: its score and id, as `next` gave them. */
    after: z.string().min(1).max(120).optional(),
    limit: z.coerce.number().int().min(1).max(60).default(24),
});
export type SuggestionsQuery = z.infer<typeof suggestionsQuerySchema>;

export const personCardSchema = z.object({
    /** What the card is: an appearance, or an item's person as decided. */
    id: z.string(),
    mediaId: z.string(),
    kind: mediaKindSchema,
    title: z.string(),
    moments: z.number(),
    face: faceReviewFaceSchema,
    others: z.array(faceReviewFaceSchema),
    /** Every face of theirs on the item the card speaks for. */
    faceIds: z.array(z.string()),
    /** The item's file, named on the card. */
    file: itemFileSchema,
});
export type PersonCard = z.infer<typeof personCardSchema>;

/**
 * How an item names a performer (§5f "New people", "Names on their items"): carried as a tag, or
 * found in its own text — the file name, its title, the screen (OCR) or its metadata.
 */
export const nameClueSourceSchema = z.enum(["tagged", "filename", "title", "screen", "metadata"]);
export type NameClueSource = z.infer<typeof nameClueSourceSchema>;

/** A suggestion is a person card with how alike they are, and whether the item's text names them. */
export const suggestionSchema = personCardSchema.extend({
    /** Null for one set aside that has since come to look more like somebody else. */
    score: z.number().nullable(),
    /** The runner-up's score: with `score` and the kind, how often matches like it were right. */
    second: z.number().nullable(),
    /** The clearest face alone against them, for the closer look; null until a run fills it. */
    bestFaceScore: z.number().nullable(),
    /** The item's own text names them too. */
    named: z.boolean(),
    /**
     * The performers the item already names, and how: a name in the file or on screen backs the
     * suggestion; another performer tagged there may be who this is instead.
     */
    itemNames: z.array(
        z.object({
            tagId: z.string(),
            name: z.string(),
            sources: z.array(nameClueSourceSchema),
            /** The alias that matched, when it was not the tag's own name (§5b "Aliases"). */
            matchedAlias: z.string().nullable(),
        })
    ),
});
export type Suggestion = z.infer<typeof suggestionSchema>;

export const suggestionsPageSchema = z.object({
    performer: z.object({ id: z.string(), name: z.string(), pictureUrl: z.string().nullable() }),
    suggestions: z.array(suggestionSchema),
    next: z.string().nullable(),
});
export type SuggestionsPage = z.infer<typeof suggestionsPageSchema>;

/**
 * Saying who people in items are, a page of cards at once: one decision. `is` tags the items and
 * confirms the person's faces; `isNot` refuses them for the performer — that person only, not the
 * item, which may hold them elsewhere. `later` sets the person aside, not
 * suggested as them until `askAgain`.
 */
export const suggestionDecisionSchema = z.object({
    tagId: z.string().min(1).max(64),
    people: z
        .array(
            z.object({
                mediaId: z.string().min(1).max(64),
                faceIds: z.array(z.string().min(1).max(64)).min(1).max(24),
                shownFaceId: z.string().min(1).max(64),
                verdict: z.enum(["is", "isNot", "later", "askAgain"]),
            })
        )
        .min(1)
        .max(60),
});
export type SuggestionDecision = z.infer<typeof suggestionDecisionSchema>;

/**
 * A performer's Faces tab (§5f "Their faces"): their confirmed people, those their items' tags settle, their own items with
 * nobody confirmed to pick from, and the people ruled out — every one a card, each correctable.
 */

export const performerPeopleQuerySchema = z.object({
    section: z.enum(["confirmed", "byTag", "items", "ruledOut"]),
    /** Ruled out: also the faces refused along with others, nobody saw. */
    all: z.coerce.boolean().default(false),
    page: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(60).default(24),
});
export type PerformerPeopleQuery = z.infer<typeof performerPeopleQuerySchema>;

export const performerPeoplePageSchema = z.object({
    /** Confirmed and ruled out: a card an item. By tag: a card a person. Their items: an item's people, to pick one. */
    groups: z.array(
        z.object({ mediaId: z.string(), title: z.string(), people: z.array(personCardSchema) })
    ),
    hasMore: z.boolean(),
    total: z.number(),
    /** Said to have no single face (§5f): face matching leaves them out. */
    noSingleFace: z.object({ since: z.string() }).nullable(),
});
export type PerformerPeoplePage = z.infer<typeof performerPeoplePageSchema>;

/**
 * What a performer's Faces tab says, a page of cards at once: one decision, except a restore.
 * `takeBack` — confirmed, or settled by a tag, but not them; `pick` — this person on their item is them; `restore` —
 * ruled out by mistake, undecided again.
 */
export const performerPeopleDecisionSchema = z.object({
    action: z.enum(["takeBack", "pick", "restore"]),
    people: z
        .array(
            z.object({
                mediaId: z.string().min(1).max(64),
                faceIds: z.array(z.string().min(1).max(64)).min(1).max(24),
                shownFaceId: z.string().min(1).max(64),
            })
        )
        .min(1)
        .max(60),
});
export type PerformerPeopleDecision = z.infer<typeof performerPeopleDecisionSchema>;

/**
 * A performer's face from a few of their items, beside one that may be them (§5f "Suggestions").
 * `confirmed` false: nobody has confirmed a face of theirs, and these are the people most like them
 * on items tagged with them.
 */
export const faceComparisonSchema = z.object({
    faces: z.array(faceReviewFaceSchema),
    confirmed: z.boolean(),
});
export type FaceComparison = z.infer<typeof faceComparisonSchema>;

/**
 * People in this item (§5f "People in this item"): every person in it, each with what is known —
 * confirmed by you or tagged by the app, suggested, or nobody yet — and the performers its own
 * text names who are not on it. What replaces "Maybe in this item".
 */
export const itemPeopleSchema = z.object({
    people: z.array(
        z.object({
            card: personCardSchema,
            /**
             * `byTag`: taken to be them because the item is tagged with them (§5f "Settled by a
             * tag"). `setAside`: "Not naming them" — nobody to ask about until asked again.
             */
            state: z.enum(["confirmed", "byTag", "suggested", "unknown", "setAside"]),
            /** Who: confirmed as, or suggested; with their picture, to compare the face with. */
            performer: z
                .object({ id: z.string(), name: z.string(), pictureUrl: z.string().nullable() })
                .nullable(),
            /**
             * How sure a suggestion is (§5f "How sure"): the person's score and the runner-up's,
             * who the runner-up is, and the clearest face alone. Null unless suggested.
             */
            match: z
                .object({
                    score: z.number(),
                    second: z.number(),
                    runnerUp: z.object({ id: z.string(), name: z.string() }).nullable(),
                    bestFaceScore: z.number().nullable(),
                })
                .nullable(),
            /** Confirmed, and the item's tag was made by the app's own matching. */
            byApp: z.boolean(),
            /** The item already carries them. */
            tagged: z.boolean(),
            /**
             * For somebody nobody matched: the performers already in this item — tagged on it, or
             * a face confirmed as them — who they may be, one person split in two. Their own
             * closest match first; none they were refused for. Empty for everybody else.
             */
            inItem: z.array(
                z.object({
                    id: z.string(),
                    name: z.string(),
                    pictureUrl: z.string().nullable(),
                    why: z.enum(["tagged", "confirmed"]),
                    closest: z.boolean(),
                })
            ),
            /**
             * For somebody nobody matched: the new person they are part of (§5f "New people"), and
             * how many other items have them. Null where they were seen nowhere else.
             */
            newPerson: z.object({ id: z.string(), items: z.number() }).nullable(),
        })
    ),
    named: z.array(
        z.object({
            tagId: z.string(),
            name: z.string(),
            fields: z.array(z.enum(mentionFields)),
            /** The alias that matched, when it was not the tag's own name (§5b "Aliases"). */
            matchedAlias: z.string().nullable(),
        })
    ),
});
export type ItemPeople = z.infer<typeof itemPeopleSchema>;

const itemPerson = z.object({
    faceIds: z.array(z.string().min(1).max(64)).min(1).max(24),
    shownFaceId: z.string().min(1).max(64),
});

/**
 * What the item's page says of a person in it, or of a performer its text names: one decision.
 * `is` tags the item if it does not carry them and confirms the person's faces; `isNot` refuses
 * the person for them, taking back a confirmation; `name` is `is` for a name typed, coined if new;
 * `unnamed` is `is` for a new performer nobody can name yet (§6 "Mystery performers");
 * `addNamed` tags a performer the text names; `refuseNamed` is "not them" on the item. `setAside`
 * is "Not naming them" (the set-aside of New people's same button); `askAgain` takes it back.
 */
export const itemPeopleDecisionSchema = z.discriminatedUnion("action", [
    z.object({ action: z.literal("setAside"), person: itemPerson }),
    z.object({ action: z.literal("askAgain"), person: itemPerson }),
    z.object({ action: z.literal("is"), tagId: z.string().min(1).max(64), person: itemPerson }),
    z.object({ action: z.literal("isNot"), tagId: z.string().min(1).max(64), person: itemPerson }),
    z.object({ action: z.literal("name"), name: tagNameSchema, person: itemPerson }),
    z.object({ action: z.literal("unnamed"), person: itemPerson }),
    z.object({ action: z.literal("addNamed"), tagId: z.string().min(1).max(64) }),
    z.object({ action: z.literal("refuseNamed"), tagId: z.string().min(1).max(64) }),
]);
export type ItemPeopleDecision = z.infer<typeof itemPeopleDecisionSchema>;

/**
 * The most of a new person's items opened at once (§5f "New people"): all of them for nearly
 * everybody — a median of four — and what "Not naming them" covers.
 */
export const MAX_PERSON_ITEMS = 60;

/**
 * New people (§5f "New people"): people in items who match nobody known, gathered across the
 * library, a row each to open one at a time. What replaces Unnamed.
 */
export const newPeopleQuerySchema = z.object({
    page: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type NewPeopleQuery = z.infer<typeof newPeopleQuerySchema>;

/** A performer a person's items already name, and on how many of them: a name to offer. */
export const nameClueSchema = z.object({
    tagId: z.string(),
    name: z.string(),
    /** Of the person's items, how many name them. */
    items: z.number(),
    sources: z.array(nameClueSourceSchema),
    /** The alias they are named by, from the first item whose text names them (§5b "Aliases"). */
    matchedAlias: z.string().nullable(),
});
export type NameClue = z.infer<typeof nameClueSchema>;

/** The list: a row each, the most items first, to open one at a time. */
export const newPeoplePageSchema = z.object({
    people: z.array(
        z.object({
            /** The gathering: made anew each references run, so only good for this visit. */
            id: z.string(),
            /** Items it is on. */
            items: z.number(),
            /** Their clearest face. */
            face: faceReviewFaceSchema,
            /** The name their items most often carry, if any does. */
            clue: nameClueSchema.nullable(),
        })
    ),
    hasMore: z.boolean(),
    total: z.number(),
});
export type NewPeoplePage = z.infer<typeof newPeoplePageSchema>;

/** One new person, opened: a card for each of their items, and the names those items carry. */
export const newPersonSchema = z.object({
    id: z.string(),
    items: z.number(),
    cards: z.array(personCardSchema),
    clues: z.array(nameClueSchema),
    /**
     * The known performer nearest them on any of their items, short of a match (§5f "How sure"):
     * with the score, runner-up and kind it was measured on. Null where no reference is near.
     */
    closest: z
        .object({
            tagId: z.string(),
            name: z.string(),
            kind: mediaKindSchema,
            score: z.number(),
            second: z.number(),
        })
        .nullable(),
});
export type NewPerson = z.infer<typeof newPersonSchema>;

/** People set aside ("Not naming them"), a press at a time, the latest first. */
export const setAsideQuerySchema = z.object({
    /** Where the page starts, as `next` gave it. */
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
    limit: z.coerce.number().int().min(1).max(20).default(8),
});
export type SetAsideQuery = z.infer<typeof setAsideQuerySchema>;

export const setAsidePageSchema = z.object({
    people: z.array(
        z.object({
            /** The press that set them aside. */
            id: z.string(),
            decidedAt: z.string(),
            cards: z.array(personCardSchema),
            clues: z.array(nameClueSchema),
        })
    ),
    next: z.number().int().nullable(),
});
export type SetAsidePage = z.infer<typeof setAsidePageSchema>;

const newPeoplePeople = z
    .array(
        z.object({
            mediaId: z.string().min(1).max(64),
            faceIds: z.array(z.string().min(1).max(64)).min(1).max(24),
            shownFaceId: z.string().min(1).max(64),
        })
    )
    .min(1)
    // Their items, and up to a hundred more found where else they were seen.
    .max(MAX_PERSON_ITEMS + 100);

/** A performer as a decision names them: one picked, or a name typed — coined if new. */
export const performerNamedSchema = z.discriminatedUnion("by", [
    z.object({ by: z.literal("name"), name: tagNameSchema }),
    z.object({ by: z.literal("id"), tagId: z.string().min(1).max(64) }),
]);
export type PerformerNamed = z.infer<typeof performerNamedSchema>;

/** The same, or a new one nobody can name yet (§6 "Mystery performers"). */
const performerOrUnnamedSchema = z.discriminatedUnion("by", [
    ...performerNamedSchema.options,
    z.object({ by: z.literal("unnamed") }),
]);

/**
 * What is said of a new person's cards, those ticked: `name` — they are this performer, picked or
 * coined, or a new one nobody can name (§6 "Mystery performers") — `notOnePerson` — out of every gathering for good — `later` — set aside, not named — or
 * `askAgain`, of people set aside: asked about again.
 */
export const newPeopleDecisionSchema = z.discriminatedUnion("action", [
    z.object({
        action: z.literal("name"),
        performer: performerOrUnnamedSchema,
        people: newPeoplePeople,
    }),
    z.object({ action: z.literal("notOnePerson"), people: newPeoplePeople }),
    z.object({ action: z.literal("later"), people: newPeoplePeople }),
    z.object({ action: z.literal("askAgain"), people: newPeoplePeople }),
]);
export type NewPeopleDecision = z.infer<typeof newPeopleDecisionSchema>;

/**
 * Who is this? (§5f "Who is this?"): the faces on the frame on screen, read by the worker, and for
 * each the items across the library whose faces are most like it.
 */
export const faceSearchStateSchema = z.enum(["pending", "running", "done", "failed"]);
export type FaceSearchState = z.infer<typeof faceSearchStateSchema>;

export const faceSearchStartSchema = z.object({
    mediaId: z.string().min(1).max(64),
    atMs: z.number().int().min(0),
});
export type FaceSearchStart = z.infer<typeof faceSearchStartSchema>;

/**
 * Where else a person is seen (§5f "New people", "Elsewhere"): a search of the library from their
 * faces already stored, rather than a frame. Answered as a search with one face, the person.
 */
export const elsewhereStartSchema = z.object({
    faceIds: z.array(z.string().min(1).max(64)).min(1).max(300),
});
export type ElsewhereStart = z.infer<typeof elsewhereStartSchema>;

const faceBoxSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });

/** What the worker stores: each face on the frame, and the stored faces nearest it. */
export const storedFaceSearchSchema = z.array(
    faceBoxSchema.extend({
        /**
         * The stored face in the item asked from that is this one, if any is near enough: whose
         * person naming it confirms there. Absent from searches made before it was kept.
         */
        self: z.object({ vectorIndex: z.number(), score: z.number() }).nullable().optional(),
        /**
         * The performers whose references are most like this face, best first. Absent from
         * searches made before they were asked.
         */
        performers: z.array(z.object({ tagId: z.string(), score: z.number() })).optional(),
        matches: z.array(
            z.object({ mediaId: z.string(), vectorIndex: z.number(), score: z.number() })
        ),
        /**
         * What adding this face to the item takes (§5f "A face the scan missed"): where its vector
         * is in the search's kept file, how large and how sure it is, and the kept frame's size.
         * Absent for an uploaded picture, and from searches made before it was kept.
         */
        kept: z
            .object({
                vectorIndex: z.number(),
                eyes: z.number(),
                score: z.number(),
                width: z.number(),
                height: z.number(),
            })
            .optional(),
    })
);
export type StoredFaceSearch = z.infer<typeof storedFaceSearchSchema>;

/**
 * What the item asked from already knows of a face on the frame (§5f "A face the scan missed"):
 * `new`, that it has no such person, so naming the face adds it; or `known`, the person taken to be
 * the same one, by the stored face shown.
 */
export const faceStandingSchema = z.discriminatedUnion("state", [
    z.object({ state: z.literal("new") }),
    z.object({
        state: z.literal("known"),
        /** Who that person is confirmed as, if anybody. */
        performer: z.object({ tagId: z.string(), name: z.string() }).nullable(),
        shown: faceReviewFaceSchema.nullable(),
        /** Added from this very frame, so there is no mistaking it for somebody else. */
        added: z.boolean(),
    }),
]);
export type FaceStanding = z.infer<typeof faceStandingSchema>;

export const faceSearchSchema = z.object({
    id: z.string(),
    state: faceSearchStateSchema,
    error: z.string().nullable(),
    /** The faces found, as fractions of the frame, left to right. */
    faces: z.array(
        faceBoxSchema.extend({
            /** Null where there is no item to add it to: an uploaded picture. */
            standing: faceStandingSchema.nullable(),
        })
    ),
});
export type FaceSearch = z.infer<typeof faceSearchSchema>;

export const faceSearchMatchesSchema = z.object({
    matches: z.array(
        z.object({
            face: faceReviewFaceSchema,
            title: z.string(),
            score: z.number(),
            /** Who the face is confirmed as, if anybody. */
            confirmed: z.object({ tagId: z.string(), name: z.string() }).nullable(),
            /** The item's performers. */
            performers: z.array(z.object({ tagId: z.string(), name: z.string() })),
            /** The same person's other moments in the item, for the closer look. */
            others: z.array(faceReviewFaceSchema),
            /** Every face of that person in the item: what saying who they are is about. */
            faceIds: z.array(z.string()),
            /** The item's file, named on the card. */
            file: itemFileSchema,
        })
    ),
    /**
     * Who the face most likely is, best first and only a few: whom the person on the frame is
     * already confirmed as in the item asked from, then by how alike (null where nothing scored
     * them). `here`: confirmed as, or only tagged on, the item asked from.
     */
    likely: z.array(
        z.object({
            tagId: z.string(),
            name: z.string(),
            score: z.number().nullable(),
            here: z.enum(["confirmed", "tagged"]).nullable(),
        })
    ),
});
export type FaceSearchMatches = z.infer<typeof faceSearchMatchesSchema>;

/**
 * Who is this?, named (§5f): the person on the frame is this performer — picked, coined with the
 * typo check, or a new one nobody can name — and so is each candidate said to be them; those said not to be them are refused for
 * the performer. The video asked from is always tagged.
 */
export const faceSearchNameSchema = z.object({
    performer: performerOrUnnamedSchema,
    /**
     * "Not the same person": the face is not whom the item's stored faces took it for, so it is
     * added as somebody new.
     */
    notSame: z.boolean().optional(),
    people: z
        .array(
            z.object({
                mediaId: z.string().min(1).max(64),
                faceIds: z.array(z.string().min(1).max(64)).min(1).max(24),
                shownFaceId: z.string().min(1).max(64),
                verdict: z.enum(["is", "isNot"]),
            })
        )
        .max(100),
});
export type FaceSearchName = z.infer<typeof faceSearchNameSchema>;
