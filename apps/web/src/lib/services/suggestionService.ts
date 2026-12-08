import {
    AuthorizationError,
    NotFoundError,
    SUGGEST_LINE,
    SUGGEST_MARGIN,
    ValidationError,
    type FaceReviewFace,
    type Suggestion,
    type SuggestionDecision,
    type SuggestionPerformers,
    type SuggestionPerformersQuery,
    type SuggestionsPage,
    type SuggestionsQuery,
} from "@private-stock/core";
import { appearanceRepo, db, faceDecisionRepo, tagRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { cardFiles, itemNames, sayWhoTheyAre, visiblePeople } from "./facePeople";
import { confirmationsChanged, reviewFace } from "./faceService";
import { inRoom } from "./room";
import { picturesFor } from "./tagPictureService";

/**
 * Suggestions (§5f "Suggestions"): people in items — one person in one item — whose faces together
 * look clearly like a performer, asked about a performer at a time. Only what the data backs:
 * legible, at `SUGGEST_LINE` with `SUGGEST_MARGIN` over anybody else, never what anybody already
 * decided. The rest is not asked about.
 *
 * Administrators only, as every face decision is.
 */

const LINES = { line: SUGGEST_LINE, margin: SUGGEST_MARGIN };

/** How many more of a person's faces a card offers for a closer look. */
const OTHERS = 3;

const requireAdmin = (auth: AuthContext): void => {
    if (!auth.scopes.includes("admin")) {
        throw new AuthorizationError("Only an administrator can say who is in an item");
    }
};

const libraryPerformer = (tagId: string, auth: AuthContext) => {
    const tag = tagRepo.findById(tagId);

    if (!tag || tag.kind !== "performer" || tag.ownerId !== null || !inRoom(tag, auth)) {
        throw new NotFoundError("Performer not found");
    }

    return tag;
};

export const suggestionPerformers = (
    query: SuggestionPerformersQuery,
    auth: AuthContext
): SuggestionPerformers => {
    requireAdmin(auth);

    const kind = query.media ?? null;
    const rows =
        query.view === "setAside"
            ? appearanceRepo.setAsidePerformers(auth.accessibleRootIds, kind)
            : appearanceRepo.suggestedPerformers(auth.accessibleRootIds, LINES, kind);
    const pictures = picturesFor(
        rows.map((row) => row.tagId),
        auth
    );

    return {
        performers: rows.flatMap((row) => {
            const tag = tagRepo.findById(row.tagId);

            // A copy of another room's item may carry its setting aside (§21): not this room's name.
            return tag && inRoom(tag, auth)
                ? [
                      {
                          tagId: tag.id,
                          name: tag.name,
                          pictureUrl: pictures.get(tag.id)?.smallUrl ?? null,
                          count: row.count,
                      },
                  ]
                : [];
        }),
    };
};

const cursor = (row: { score: number | null; id: string }): string =>
    `${row.score ?? appearanceRepo.UNSCORED}|${row.id}`;

const parseCursor = (raw: string | undefined): { score: number; id: string } | null => {
    if (!raw) return null;

    const at = raw.indexOf("|");
    const score = Number(raw.slice(0, at));

    return at > 0 && Number.isFinite(score) ? { score, id: raw.slice(at + 1) } : null;
};

export const suggestions = (query: SuggestionsQuery, auth: AuthContext): SuggestionsPage => {
    requireAdmin(auth);

    const tag = libraryPerformer(query.tagId, auth);
    const asked = {
        tagId: tag.id,
        rootIds: auth.accessibleRootIds,
        kind: query.media ?? null,
        after: parseCursor(query.after),
        limit: query.limit + 1,
    };
    const rows =
        query.view === "setAside"
            ? appearanceRepo.setAsideSuggestions(asked)
            : appearanceRepo.suggestions({ ...asked, lines: LINES });
    const page = rows.slice(0, query.limit);
    const files = cardFiles(page);
    const names = itemNames(
        page.map((row) => row.mediaId),
        auth
    );
    const faces = new Map<string, FaceReviewFace[]>();
    const ids = new Map<string, string[]>();

    for (const face of appearanceRepo.appearanceFaces(page.map((row) => row.id))) {
        faces.set(face.appearanceId, [
            ...(faces.get(face.appearanceId) ?? []),
            ...reviewFace(face),
        ]);
        ids.set(face.appearanceId, [...(ids.get(face.appearanceId) ?? []), face.id]);
    }

    return {
        performer: {
            id: tag.id,
            name: tag.name,
            pictureUrl: picturesFor([tag.id], auth).get(tag.id)?.smallUrl ?? null,
        },
        suggestions: page.flatMap((row): Suggestion[] => {
            const own = faces.get(row.id) ?? [];
            const best = own.find((face) => face.id === row.bestFaceId) ?? own[0];

            return best
                ? [
                      {
                          id: row.id,
                          mediaId: row.mediaId,
                          kind: row.kind,
                          title: row.title,
                          moments: row.faceCount,
                          face: best,
                          others: own.filter((face) => face.id !== best.id).slice(0, OTHERS),
                          faceIds: ids.get(row.id) ?? [],
                          file: files.get(row.mediaId)!,
                          score: row.score,
                          second: row.second,
                          bestFaceScore: row.bestFaceScore,
                          named: row.named === 1,
                          itemNames: names.get(row.mediaId) ?? [],
                      },
                  ]
                : [];
        }),
        next: rows.length > query.limit ? cursor(page[page.length - 1]) : null,
    };
};

/**
 * Say who people in items are, a page of cards at once: one decision, listed in History and
 * undoable there. Those that are them tag their items, as one batch, and confirm their faces; those
 * that are not are refused for the performer — the person, not the item. Those left unsure are set
 * aside, a decision of their own so that each is undone alone; asking again undoes that. Only faces
 * on the item named, on items this viewer can see.
 */
export const decideSuggestions = (
    decision: SuggestionDecision,
    auth: AuthContext
): { tagged: number; refused: number; setAside: number } => {
    requireAdmin(auth);

    const tag = libraryPerformer(decision.tagId, auth);
    const people = visiblePeople(decision.people, auth);

    if (people.length === 0) {
        throw new ValidationError("None of those are there to decide about any more");
    }

    const them = people.filter((person) => person.verdict === "is");
    const notThem = people.filter((person) => person.verdict === "isNot");

    const unsure = people.filter((person) => person.verdict === "later");
    const again = people.filter((person) => person.verdict === "askAgain");
    const decided = them.length + notThem.length > 0;
    const press = { actor: "user", userId: auth.userId, tagId: tag.id, surface: "review" } as const;

    const tagged = db.transaction(() => {
        for (const person of again) {
            appearanceRepo.askSuggestionAgain(person.faceIds, tag.id, auth.userId);
        }

        if (unsure.length > 0) {
            faceDecisionRepo.record({ ...press, verdict: "later" }, () => {
                for (const person of unsure) {
                    appearanceRepo.setAsideSuggestion(person.faceIds, tag.id, auth.userId);
                }
            });
        }

        if (!decided) return 0;

        return faceDecisionRepo.record(
            { ...press, verdict: them.length > 0 ? "is" : "isNot" },
            () =>
                sayWhoTheyAre({
                    tag,
                    them,
                    notThem,
                    from: "from Suggestions",
                    userId: auth.userId,
                })
        ).result;
    })();

    // Setting aside says nothing of who they are, so nothing learned from faces moves.
    if (decided) confirmationsChanged();

    return { tagged, refused: notThem.length, setAside: unsure.length };
};
