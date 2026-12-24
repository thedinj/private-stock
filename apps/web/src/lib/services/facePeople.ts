import {
    NotFoundError,
    itemFile,
    type ItemFile,
    type NameClue,
    type NameClueSource,
} from "@private-stock/core";
import {
    appearanceRepo,
    db,
    faceDecisionRepo,
    mediaRepo,
    read,
    searchRepo,
    tagBatchRepo,
    tagRepo,
    type ReadPlan,
} from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { lookupMedia } from "./mediaService";
import { aliasesNaming, pairKey, type NamedPair } from "./namedByAlias";
import { inRoom, roomOf } from "./room";

/**
 * What every face surface that says who people are shares (§5f): Suggestions, New people and Who
 * is this? each ask their own question, and then do the same things with the answer — name the
 * cards' files, keep to what the asker can see, and tag, confirm and refuse as one decision.
 */

/** A person in an item, as a decision names them: every face of theirs there, and the one shown. */
export interface PersonSaid {
    mediaId: string;
    faceIds: string[];
    shownFaceId: string;
}

type FileRow = { id: string; relPath: string | null; rootLabel: string | null };

const filesByItem = (
    cards: readonly { mediaId: string; title: string }[],
    rows: readonly FileRow[]
): Map<string, ItemFile> => {
    const found = new Map(rows.map((row) => [row.id, row]));

    return new Map(
        cards.map((card) => {
            const row = found.get(card.mediaId);

            return [
                card.mediaId,
                itemFile(row?.relPath ?? null, row?.rootLabel ?? null, card.title),
            ] as const;
        })
    );
};

/**
 * The files of these cards' items, by item (§5f "A person in a video"). A card's title stands in
 * where an item's file has gone.
 */
export const cardFiles = (
    cards: readonly { mediaId: string; title: string }[]
): Map<string, ItemFile> =>
    filesByItem(cards, mediaRepo.filesOf(cards.map((card) => card.mediaId)));

/** `cardFiles` as a plan (§20), for a read made off the thread. */
export function* cardFilesReads(
    cards: readonly { mediaId: string; title: string }[]
): ReadPlan<Map<string, ItemFile>> {
    return filesByItem(
        cards,
        yield* read(
            "filesOf",
            cards.map((card) => card.mediaId)
        )
    );
}

/**
 * Of the people a decision names, those on items this viewer can see, each with only the faces
 * still on that item — a later reading may have moved some — and none left empty.
 */
export const visiblePeople = <T extends PersonSaid>(
    people: readonly T[],
    auth: AuthContext
): T[] => {
    const visible = new Set(
        lookupMedia(
            people.map((person) => person.mediaId),
            auth
        ).items.map((item) => item.id)
    );

    return people.flatMap((person) => {
        if (!visible.has(person.mediaId)) return [];

        const faceIds = appearanceRepo.facesOnItem(person.mediaId, person.faceIds);

        return faceIds.length > 0 ? [{ ...person, faceIds }] : [];
    });
};

/** Whether a name would coin a performer: none in this room goes by it. */
export const wouldCoin = (name: string, auth: AuthContext): boolean =>
    !tagRepo.resolveName(roomOf(auth), "performer", name, null);

/**
 * The library performer a decision names: one picked by id, or one named — coined when nobody goes
 * by the name — or a new one nobody can name (§6 "Mystery performers"). Inside the decision's transaction, so a coined name goes with an undo. Throws for
 * anything but a library performer of the asker's room.
 */
export const performerNamed = (
    performer: { by: "id"; tagId: string } | { by: "name"; name: string } | { by: "unnamed" },
    auth: AuthContext
) => {
    const tagId =
        performer.by === "id"
            ? performer.tagId
            : performer.by === "unnamed"
              ? tagRepo.coinMysteryPerformer(roomOf(auth), auth.userId)
              : tagRepo.ensureTag(roomOf(auth), "performer", performer.name, null, auth.userId);
    const tag = tagRepo.findById(tagId);

    if (!tag || tag.kind !== "performer" || tag.ownerId !== null || !inRoom(tag, auth)) {
        throw new NotFoundError("Performer not found");
    }

    // The decision is about them, which a name typed only now says.
    faceDecisionRepo.nameActive(tag.id);

    return tag;
};

/**
 * Say who people are, inside a decision's transaction: those that are them confirmed — every face
 * of each, the one shown `shown` — and their items tagged as one batch, with `alsoTag` (an item
 * tagged whoever is found in it); those that are not refused for the performer, the person and not
 * the item. Returns how many items were tagged.
 */
export const sayWhoTheyAre = (input: {
    tag: { id: string; name: string };
    them: readonly PersonSaid[];
    notThem?: readonly PersonSaid[];
    alsoTag?: readonly string[];
    /** Where it was said, for the batch's summary: "from Suggestions". */
    from: string;
    userId: string;
}): number => {
    const { tag, them, notThem = [], alsoTag = [], from, userId } = input;

    for (const person of them) {
        appearanceRepo.confirmPerson(person.faceIds, person.shownFaceId, tag.id, userId);
    }

    for (const person of notThem) {
        appearanceRepo.refusePerson(person.faceIds, person.shownFaceId, tag.id, userId);
    }

    const mediaIds = [...new Set([...alsoTag, ...them.map((person) => person.mediaId)])];

    if (mediaIds.length === 0) return 0;

    const { assigned } = tagBatchRepo.applyAssignments({
        userId,
        scope: null,
        summary: `${tag.name} on ${mediaIds.length} ${mediaIds.length === 1 ? "item" : "items"}, ${from}`,
        assignments: mediaIds.map((mediaId) => ({ mediaId, tagId: tag.id })),
        foundBy: "face",
    });

    searchRepo.requestReindex(mediaIds);

    return assigned;
};

/**
 * "Ask again", of people set aside (§5f): a press that set aside only them is undone, as History's
 * Undo would; one that set aside others too keeps those, and lets go of these faces alone.
 */
export const askAgain = (faceIds: readonly string[], userId: string): number =>
    db.transaction((): number => {
        let changed = 0;

        for (const { decisionId, elsewhere } of appearanceRepo.setAsideDecisions(faceIds)) {
            if (elsewhere === 0) changed += faceDecisionRepo.undo(decisionId, userId).faces;
        }

        // Whatever is still set aside: a wider press's, or one from before decisions were kept.
        return changed + appearanceRepo.unsetAsidePeople(faceIds);
    })();

/** Strongest first: an item's tag, then what is on screen, its file name, title, metadata. */
const SOURCE_ORDER: readonly NameClueSource[] = [
    "tagged",
    "screen",
    "filename",
    "title",
    "metadata",
];

/** A performer an item names, and how. */
export interface ItemName {
    tagId: string;
    name: string;
    sources: NameClueSource[];
}

/** Whether an item's own text names them, rather than only its tags. */
const inText = (named: ItemName): boolean => named.sources.some((source) => source !== "tagged");

/**
 * The library performers each of these items already names (§5f "Names on their items"): carried
 * as a tag, or in its own text. Only this room's; leaves out a performer confirmed on another face
 * there, and a name refused for the item.
 */
const namesByItem = (mediaIds: readonly string[], auth: AuthContext): Map<string, ItemName[]> => {
    const sources = new Map<string, Map<string, Set<NameClueSource>>>();

    for (const row of appearanceRepo.namesOnItems(mediaIds)) {
        const onItem = sources.get(row.mediaId) ?? new Map<string, Set<NameClueSource>>();

        onItem.set(row.tagId, (onItem.get(row.tagId) ?? new Set()).add(row.source));
        sources.set(row.mediaId, onItem);
    }

    const names = new Map<string, string | null>();
    const nameOf = (tagId: string): string | null => {
        if (!names.has(tagId)) {
            const tag = tagRepo.findById(tagId);

            names.set(tagId, tag && inRoom(tag, auth) ? tag.name : null);
        }

        return names.get(tagId) ?? null;
    };

    return new Map(
        [...sources].map(([mediaId, onItem]) => [
            mediaId,
            [...onItem].flatMap(([tagId, how]): ItemName[] => {
                const name = nameOf(tagId);

                return name
                    ? [{ tagId, name, sources: SOURCE_ORDER.filter((source) => how.has(source)) }]
                    : [];
            }),
        ])
    );
};

/** `namesByItem`, each with the alias the item's text names them by (§5b "Aliases"). */
export const itemNames = (
    mediaIds: readonly string[],
    auth: AuthContext
): Map<string, (ItemName & { matchedAlias: string | null })[]> => {
    const byItem = namesByItem(mediaIds, auth);
    const aliases = aliasesNaming(
        [...byItem].flatMap(([mediaId, names]) =>
            names.filter(inText).map(({ tagId, name }) => ({ mediaId, tagId, name }))
        )
    );

    return new Map(
        [...byItem].map(([mediaId, names]) => [
            mediaId,
            names.map((named) => ({
                ...named,
                matchedAlias: aliases.get(pairKey(mediaId, named.tagId)) ?? null,
            })),
        ])
    );
};

/**
 * The performers some of a person's items name, the most items first (§5f "Names on their
 * items"): each with how many and every way they are named — a name to offer.
 */
export const cluesFor = (mediaIds: readonly string[], auth: AuthContext): NameClue[] => {
    const byTag = new Map<string, { name: string; items: number; sources: Set<NameClueSource> }>();
    /** One item each is named on in words: reading every item's text would be too many reads. */
    const worded = new Map<string, NamedPair>();

    for (const [mediaId, names] of namesByItem(mediaIds, auth)) {
        for (const named of names) {
            const clue = byTag.get(named.tagId) ?? {
                name: named.name,
                items: 0,
                sources: new Set<NameClueSource>(),
            };

            clue.items += 1;
            for (const source of named.sources) clue.sources.add(source);
            byTag.set(named.tagId, clue);

            if (inText(named) && !worded.has(named.tagId)) {
                worded.set(named.tagId, { mediaId, tagId: named.tagId, name: named.name });
            }
        }
    }

    const aliases = aliasesNaming([...worded.values()]);
    const aliasFor = (tagId: string): string | null => {
        const pair = worded.get(tagId);

        return pair ? (aliases.get(pairKey(pair.mediaId, tagId)) ?? null) : null;
    };

    return [...byTag]
        .map(([tagId, clue]) => ({
            tagId,
            name: clue.name,
            items: clue.items,
            sources: SOURCE_ORDER.filter((source) => clue.sources.has(source)),
            matchedAlias: aliasFor(tagId),
        }))
        .sort((a, b) => b.items - a.items || a.name.localeCompare(b.name));
};
