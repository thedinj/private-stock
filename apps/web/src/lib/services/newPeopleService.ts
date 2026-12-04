import {
    AuthorizationError,
    MAX_PERSON_ITEMS,
    NEW_PERSON_MIN_ITEMS,
    NotFoundError,
    ValidationError,
    normalizeName,
    type ItemFile,
    type NewPeopleDecision,
    type NewPeoplePage,
    type NewPeopleQuery,
    type NewPerson,
    type PersonCard,
    type SetAsidePage,
    type SetAsideQuery,
} from "@private-stock/core";
import { appearanceRepo, db, faceDecisionRepo, jobRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import {
    askAgain,
    cardFiles,
    cluesFor,
    performerNamed,
    sayWhoTheyAre,
    visiblePeople,
    wouldCoin,
} from "./facePeople";
import { confirmationsChanged, reviewFace } from "./faceService";
import { vocabularyChanged } from "./ocrMatchHooks";

/**
 * New people (§5f "New people"): people in items who match nobody known, gathered across the
 * library — only gatherings on `NEW_PERSON_MIN_ITEMS` items or more, the most items first. A list,
 * a row each, and one person opened at a time: a card for each of their items, naming its file,
 * and the performers those items already name. Name them — a performer picked or coined — and
 * their items are tagged and their faces confirmed, which is a reference for every other item of
 * theirs; or say they are not one person, or set them aside, to be found under Set aside and asked
 * again. What replaces Unnamed.
 *
 * Administrators only, as every face decision is.
 */

/** How many more of a person's faces a card offers for a closer look. */
const OTHERS = 3;

const requireAdmin = (auth: AuthContext): void => {
    if (!auth.scopes.includes("admin")) {
        throw new AuthorizationError("Only an administrator can name people");
    }
};

/** A person in an item, as a card: their clearest face, a few more, and the item's file. */
const cardsOf = (
    people: readonly {
        id: string;
        mediaId: string;
        kind: "video" | "image";
        title: string;
        bestFaceId: string;
        moments: number;
    }[]
): PersonCard[] => {
    const faces = appearanceRepo.appearanceFaces(people.map((person) => person.id));
    const crops = new Map(faces.flatMap(reviewFace).map((face) => [face.id, face]));
    const files: Map<string, ItemFile> = cardFiles(people);
    const facesOf = new Map<string, string[]>();

    for (const face of faces) {
        facesOf.set(face.appearanceId, [...(facesOf.get(face.appearanceId) ?? []), face.id]);
    }

    return people.flatMap((person): PersonCard[] => {
        const best = crops.get(person.bestFaceId);
        const own = facesOf.get(person.id) ?? [];

        return best
            ? [
                  {
                      id: person.id,
                      mediaId: person.mediaId,
                      kind: person.kind,
                      title: person.title,
                      moments: person.moments,
                      face: best,
                      others: own
                          .filter((id) => id !== person.bestFaceId)
                          .slice(0, OTHERS)
                          .flatMap((id) => crops.get(id) ?? []),
                      faceIds: own,
                      file: files.get(person.mediaId)!,
                  },
              ]
            : [];
    });
};

/** The list: a row for each new person, their clearest face, and the name their items most carry. */
export const newPeople = (query: NewPeopleQuery, auth: AuthContext): NewPeoplePage => {
    requireAdmin(auth);

    const roots = auth.accessibleRootIds;
    const offset = query.page * query.limit;
    const { rows, total } = appearanceRepo.newPeople(
        roots,
        NEW_PERSON_MIN_ITEMS,
        offset,
        query.limit
    );
    const people = appearanceRepo.newPersonPeople(
        rows.map((row) => row.newPersonId),
        roots,
        MAX_PERSON_ITEMS
    );
    // Legible and most seen first: the first of each is who the row shows.
    const first = new Map<string, (typeof people)[number]>();

    for (const person of people) {
        if (!first.has(person.newPersonId)) first.set(person.newPersonId, person);
    }

    const crops = new Map(
        appearanceRepo
            .appearanceFaces([...first.values()].map((person) => person.id))
            .flatMap(reviewFace)
            .map((face) => [face.id, face])
    );

    return {
        people: rows.flatMap((row): NewPeoplePage["people"] => {
            const shown = first.get(row.newPersonId);
            const face = shown && crops.get(shown.bestFaceId);

            if (!face) return [];

            const [clue] = cluesFor(
                people
                    .filter((person) => person.newPersonId === row.newPersonId)
                    .map((person) => person.mediaId),
                auth
            );

            return [{ id: row.newPersonId, items: row.items, face, clue: clue ?? null }];
        }),
        hasMore: offset + query.limit < total,
        total,
    };
};

/**
 * One new person, opened: a card for each of their items still undecided — all of them for nearly
 * everybody — and the performers those items name. A gathering is made anew whenever anything
 * changed, so one opened from an older list may have gone.
 */
export const newPerson = (id: string, auth: AuthContext): NewPerson => {
    requireAdmin(auth);

    const people = appearanceRepo.newPersonPeople([id], auth.accessibleRootIds, MAX_PERSON_ITEMS);

    if (people.length === 0) {
        throw new NotFoundError(
            "This person has changed since the list was read: named, set aside, or gathered again with others. Refresh the list."
        );
    }

    return {
        id,
        items: people.length,
        cards: cardsOf(people),
        clues: cluesFor(
            people.map((person) => person.mediaId),
            auth
        ),
    };
};

const setAsideCursor = (press: { decidedAt: string; decisionId: string }): string =>
    `${press.decidedAt}|${press.decisionId}`;

const parseSetAsideCursor = (raw: string | undefined): { at: string; id: string } | null => {
    if (!raw) return null;

    const at = raw.indexOf("|");

    return at > 0 ? { at: raw.slice(0, at), id: raw.slice(at + 1) } : null;
};

/**
 * Set aside (§5f "New people"): who "Not naming them" was said of and nobody has named since, a
 * press at a time, the latest first — from New people, or from an item's page — to look at again
 * and name, or ask about again.
 */
export const setAside = (query: SetAsideQuery, auth: AuthContext): SetAsidePage => {
    requireAdmin(auth);

    const { rows, more } = appearanceRepo.setAsidePeopleByPress(
        auth.accessibleRootIds,
        parseSetAsideCursor(query.before),
        query.limit
    );
    const cards = new Map(cardsOf(rows).map((card) => [card.id, card]));
    const presses = new Map<string, typeof rows>();

    for (const row of rows)
        presses.set(row.decisionId, [...(presses.get(row.decisionId) ?? []), row]);

    const people = [...presses].map(([decisionId, held]) => ({
        id: decisionId,
        decidedAt: held[0].decidedAt,
        cards: held.flatMap((row) => cards.get(row.id) ?? []),
        clues: cluesFor(
            held.map((row) => row.mediaId),
            auth
        ),
    }));
    const last = rows[rows.length - 1];

    return {
        people,
        next: more && last ? setAsideCursor(last) : null,
    };
};

/**
 * Say who a new person is, or that they are not one person, or set them aside: one decision,
 * listed in History and undoable there. Or ask again of people set aside — itself an undoing, of
 * these faces alone where the press set aside others too (`askAgain`). Only faces on the items
 * named, on items this viewer can see.
 */
export const decideNewPeople = (
    decision: NewPeopleDecision,
    auth: AuthContext
): { changed: number; tagId: string | null; name: string | null } => {
    requireAdmin(auth);

    const people = visiblePeople(decision.people, auth);

    if (people.length === 0) {
        throw new ValidationError("None of those are there to decide about any more");
    }

    const faceIds = people.flatMap((person) => person.faceIds);

    if (decision.action === "askAgain") {
        const changed = askAgain(faceIds, auth.userId);

        // Gathered again with everybody else, to be asked about in New people.
        jobRepo.enqueueKind("faceAnchors", 200, 60);

        return { changed, tagId: null, name: null };
    }

    const named = decision.action === "name" ? decision.performer : null;

    if (named?.by === "name" && !normalizeName(named.name)) {
        throw new ValidationError("A name needs at least one letter or digit");
    }

    const coins = named?.by === "name" && wouldCoin(named.name, auth);
    const verdict =
        decision.action === "name" ? "is" : decision.action === "later" ? "later" : "notOnePerson";

    const { result } = faceDecisionRepo.record(
        {
            actor: "user",
            userId: auth.userId,
            verdict,
            tagId: named?.by === "id" ? named.tagId : null,
            surface: "review",
        },
        () =>
            db.transaction((): { changed: number; tagId: string | null; name: string | null } => {
                if (decision.action === "notOnePerson") {
                    return {
                        changed: appearanceRepo.scatterPeople(faceIds, auth.userId),
                        tagId: null,
                        name: null,
                    };
                }

                if (!named) {
                    return {
                        changed: appearanceRepo.setAsidePeople(faceIds, auth.userId),
                        tagId: null,
                        name: null,
                    };
                }

                const tag = performerNamed(named, auth);

                return {
                    changed: sayWhoTheyAre({
                        tag,
                        them: people,
                        from: "from New people",
                        userId: auth.userId,
                    }),
                    tagId: tag.id,
                    name: tag.name,
                };
            })()
    );

    // Their reference is built from what was confirmed; what was scattered leaves the gatherings.
    confirmationsChanged();
    if (decision.action !== "name") jobRepo.enqueueKind("faceAnchors", 200, 60);
    // A new name: until the rematch, nothing names them, so their Find untagged is empty (§5b).
    if (coins) vocabularyChanged("performer", null);

    return result;
};
