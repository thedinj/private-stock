import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import * as path from "node:path";

import {
    AuthorizationError,
    ConflictError,
    FACE_SEARCH_RESULTS,
    FACE_UPLOAD_DIR,
    FACE_UPLOADS_WAITING_MAX,
    LOOKS_LIKE,
    NotFoundError,
    ValidationError,
    addedFaceRelPath,
    decodeVectorFile,
    encodeVectorFile,
    matchStrength,
    normalizeName,
    storedFaceSearchSchema,
    type FaceSearch,
    type FaceSearchMatches,
    type FaceStanding,
    type FaceSearchName,
    type ElsewhereStart,
    type FaceSearchStart,
    type StoredFaceSearch,
    faceFrameRelPath,
    faceUploadRelPath,
} from "@private-stock/core";
import { loadConfig } from "@private-stock/core/server";
import {
    appearanceRepo,
    db,
    faceDecisionRepo,
    faceRepo,
    faceSearchRepo,
    read,
    runNow,
    runOffThread,
    tagRepo,
    type faceRepo as FaceRepoTypes,
    type ReadPlan,
} from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import {
    cardFilesReads,
    performerNamed,
    sayWhoTheyAre,
    visiblePeople,
    wouldCoin,
} from "./facePeople";
import { confirmationsChanged, reviewFace } from "./faceService";
import { lookupMedia, toListItem } from "./mediaService";
import { vocabularyChanged } from "./ocrMatchHooks";
import { inRoom } from "./room";

/**
 * Who is this? (§5f "Who is this?"): the faces on the frame somebody had on screen — a video's
 * moment, or a photograph whole — and for the one they choose, the items across the library whose faces are most like it — however weak the best
 * of them, since the question is where somebody was seen before.
 *
 * Administrators only, as every face surface is -- except a search from a picture somebody uploaded
 * (§14k "Utilities"), which anybody may ask and only they may see. It finds nothing more than the
 * items they could already open, and it says who nobody is: naming from it is not offered.
 */

/** How many of the same person's other moments a match offers for a closer look. */
const OTHERS = 3;

const requireAdmin = (auth: AuthContext): void => {
    if (!auth.scopes.includes("admin")) {
        throw new AuthorizationError("Only an administrator can search the library's faces");
    }
};

const visibleItem = (mediaId: string, auth: AuthContext) => {
    const [item] = lookupMedia([mediaId], auth).items;

    if (!item) {
        throw new NotFoundError("Item not found");
    }

    return item;
};

/**
 * Whether the asker may see this search: an uploaded picture's is its uploader's alone, and any
 * other is an administrator's. Said as "not found" for somebody else's upload, which is theirs.
 */
const mayRead = (
    row: { mediaId: string | null; requestedByUserId: string | null },
    auth: AuthContext
): void => {
    if (row.mediaId !== null) {
        requireAdmin(auth);
    } else if (row.requestedByUserId !== auth.userId) {
        throw new NotFoundError("That search has gone. Ask again.");
    }
};

/** The search, if it is one the asker may see: its item, if it has one, must be visible to them. */
const visibleSearch = (id: string, auth: AuthContext) => {
    const row = faceSearchRepo.find(id);

    if (!row) {
        throw new NotFoundError("That search has gone. Ask again.");
    }

    mayRead(row, auth);

    if (row.mediaId !== null) visibleItem(row.mediaId, auth);

    return row;
};

/** How old a picture with no search must be before it is swept: past the moment of its upload. */
const STRAY_UPLOAD_MS = 60 * 60 * 1000;

/**
 * Pictures whose search has gone, or never arrived, left by a worker that stopped before reading
 * them or an upload that failed between the file and its row. Only those an hour old: a picture is
 * written before its row, so a younger one may be an upload in progress.
 */
const sweepStrayUploads = async (dir: string): Promise<void> => {
    const names = await readdir(dir).catch(() => [] as string[]);
    const kept = new Set(faceSearchRepo.uploadIds().map((id) => `${id}.jpg`));

    for (const name of names) {
        if (kept.has(name)) continue;

        const file = path.join(dir, name);
        const info = await stat(file).catch(() => null);

        if (info && Date.now() - info.mtimeMs > STRAY_UPLOAD_MS) {
            await rm(file, { force: true });
        }
    }
};

/** A JPEG starts FF D8 FF; anything else was not drawn by the page, and is not decoded. */
const isJpeg = (bytes: Uint8Array): boolean =>
    bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/**
 * Who is in a picture somebody uploaded (§14k "Utilities"): the same search as a frame's, over
 * every stored face, with nothing left out. The page redraws whatever it was given as a JPEG, so
 * the worker's ffmpeg only ever decodes that one well-worn format from a stranger's bytes.
 */
export const startUploadedFaceSearch = async (
    bytes: Uint8Array,
    auth: AuthContext
): Promise<FaceSearch> => {
    if (!isJpeg(bytes)) {
        throw new ValidationError("Send the picture as a JPEG");
    }

    if (faceSearchRepo.uploadsWaiting(auth.userId) >= FACE_UPLOADS_WAITING_MAX) {
        throw new ConflictError(
            "Pictures you sent are still being read. Wait for one of them to finish."
        );
    }

    const dataDir = loadConfig().dataDir;
    const dir = path.resolve(dataDir, FACE_UPLOAD_DIR);
    const id = randomUUID();
    const file = path.resolve(dataDir, faceUploadRelPath(id));

    await sweepStrayUploads(dir);
    await mkdir(dir, { recursive: true });
    await writeFile(file, bytes);

    try {
        faceSearchRepo.startUpload(id, auth.userId);
    } catch (error) {
        await rm(file, { force: true });
        throw error;
    }

    return faceSearch(id, auth);
};

const storedOf = (resultJson: string | null): StoredFaceSearch =>
    resultJson ? storedFaceSearchSchema.parse(JSON.parse(resultJson)) : [];

type StoredFace = StoredFaceSearch[number];

/** What the item asked from knows of a face on its frame (§5f "A face the scan missed"). */
interface Known {
    /** The person there taken to be the same one; null where the item has no such person. */
    person: { faceIds: string[]; shownFaceId: string } | null;
    shown: FaceRepoTypes.ShownFace | null;
    tagId: string | null;
    /** Added from this very frame. */
    added: boolean;
    /** Whether naming the face adds it: the item has no person to confirm instead. */
    isNew: boolean;
}

/**
 * Whom the item asked from has this face as: the one somebody added from this frame, else the
 * stored face the search found nearest (`self`). A stored face seen only once is nobody's person
 * there (`APPEARANCE_MIN_VIDEO_FACES`), so it is confirmed and the face added besides; one read
 * again since the search is not known at all.
 */
const knownAs = (mediaId: string, atMs: number | null, face: StoredFace): Known => {
    const added = faceRepo.addedFaceAt(mediaId, atMs, face);

    if (added) {
        return {
            person: { faceIds: [added.id], shownFaceId: added.id },
            shown: added,
            tagId: added.tagId,
            added: true,
            isNew: false,
        };
    }

    const [shown] = face.self
        ? faceRepo.shownFacesAt([{ mediaId, vectorIndex: face.self.vectorIndex }])
        : [];

    if (!shown) {
        return { person: null, shown: null, tagId: null, added: false, isNew: true };
    }

    const theirs = shown.appearanceId
        ? appearanceRepo.appearanceFaces([shown.appearanceId]).map((one) => one.id)
        : [];

    return {
        person: { faceIds: theirs.length > 0 ? theirs : [shown.id], shownFaceId: shown.id },
        shown,
        tagId: shown.tagId,
        added: false,
        isNew: shown.appearanceId === null,
    };
};

const standingOf = (known: Known, auth: AuthContext): FaceStanding => {
    if (known.isNew) return { state: "new" };

    const tag = known.tagId ? tagRepo.findById(known.tagId) : undefined;

    return {
        state: "known",
        performer: tag && inRoom(tag, auth) ? { tagId: tag.id, name: tag.name } : null,
        shown: (known.shown ? reviewFace(known.shown)[0] : undefined) ?? null,
        added: known.added,
    };
};

/** The moment a search was of: a photograph has none, whatever its row says. */
const momentOf = (row: { mediaId: string; atMs: number }, auth: AuthContext): number | null =>
    visibleItem(row.mediaId, auth).kind === "video" ? row.atMs : null;

export const startFaceSearch = (input: FaceSearchStart, auth: AuthContext): FaceSearch => {
    requireAdmin(auth);

    const item = visibleItem(input.mediaId, auth);

    // A photograph is asked about whole: it has no moment, and the worker reads none.
    const atMs = item.kind === "video" ? input.atMs : 0;

    return faceSearch(faceSearchRepo.start(item.id, atMs, auth.userId), auth);
};

/**
 * Where else a person is seen (§5f "New people", "Elsewhere"): a search from their stored faces —
 * the worker averages them and asks the library, leaving their own items out. Only faces on items
 * the asker can see; the search belongs to the first of those items, as a frame's does to its item.
 */
export const startElsewhere = (input: ElsewhereStart, auth: AuthContext): FaceSearch => {
    requireAdmin(auth);

    const refs = faceRepo.vectorRefs(input.faceIds);
    const visible = new Set(
        lookupMedia([...new Set(refs.map((ref) => ref.mediaId))], auth).items.map((item) => item.id)
    );
    const asked = refs.filter((ref) => visible.has(ref.mediaId));

    if (asked.length === 0) {
        throw new ValidationError("None of those faces are there to search from any more");
    }

    return faceSearch(faceSearchRepo.start(asked[0].mediaId, 0, auth.userId, asked), auth);
};

export const faceSearch = (id: string, auth: AuthContext): FaceSearch => {
    const row = visibleSearch(id, auth);

    faceSearchRepo.requeueIfStranded(row, auth.userId);

    const faces = storedOf(row.resultJson);
    const { mediaId } = row;
    // Only a face on an item's frame has an item to stand in: not an uploaded picture's, nor a
    // person's stored faces asked about elsewhere.
    const atMs =
        mediaId !== null && !row.fromFacesJson && faces.length > 0
            ? { of: momentOf({ mediaId, atMs: row.atMs }, auth) }
            : null;

    return {
        id: row.id,
        state: row.state,
        error: row.error,
        faces: faces.map((face) => ({
            x: face.x,
            y: face.y,
            w: face.w,
            h: face.h,
            standing:
                mediaId !== null && atMs ? standingOf(knownAs(mediaId, atMs.of, face), auth) : null,
        })),
    };
};

/** How many names a search offers as who the face most likely is. */
const LIKELY = 5;

/**
 * Who face `face` most likely is, best first: whom its person is already confirmed as in the item
 * asked from, then by how alike — each performer by the better of their reference and the matches
 * that are theirs (`firm`). One of several on a match's item (`loose`) may not be the face, so
 * comes after all of those. A faint likeness names nobody; the cards offer their own names. A
 * performer on the item asked from counts as alike however they score: the face is in it.
 */
function* likelyPerformersReads(
    mediaId: string | null,
    face: StoredFaceSearch[number],
    matched: readonly { tagId: string; score: number; firm: boolean }[],
    tagged: readonly string[],
    auth: AuthContext
): ReadPlan<FaceSearchMatches["likely"]> {
    const [here] =
        face.self && mediaId
            ? yield* read("shownFacesAt", [{ mediaId, vectorIndex: face.self.vectorIndex }])
            : [];
    const confirmedHere = here?.tagId ?? null;
    const firm = new Map<string, number>();
    const loose = new Map<string, number>();

    for (const { tagId, score, firm: theirs } of [
        ...(face.performers ?? []).map((performer) => ({ ...performer, firm: true })),
        ...matched,
    ]) {
        const best = theirs ? firm : loose;

        if (matchStrength(score) !== "weak") {
            best.set(tagId, Math.max(score, best.get(tagId) ?? -Infinity));
        }
    }

    const scoreOf = (tagId: string): number | null => firm.get(tagId) ?? loose.get(tagId) ?? null;
    const rank = (tagId: string): number => {
        if (tagId === confirmedHere) return Infinity;

        const score = scoreOf(tagId) ?? 0;

        if (tagged.includes(tagId)) return Math.max(score, LOOKS_LIKE);

        // Likenesses are under 1, so this is below every firm one and keeps their own order.
        return firm.has(tagId) ? score : score - 1;
    };
    const candidates = [
        ...new Set([
            ...(confirmedHere ? [confirmedHere] : []),
            ...tagged,
            ...firm.keys(),
            ...loose.keys(),
        ]),
    ]
        .sort((a, b) => rank(b) - rank(a))
        .map((tagId): Omit<FaceSearchMatches["likely"][number], "name"> => ({
            tagId,
            score: scoreOf(tagId),
            here: tagId === confirmedHere ? "confirmed" : tagged.includes(tagId) ? "tagged" : null,
        }));

    const likely: FaceSearchMatches["likely"] = [];

    for (const candidate of candidates) {
        if (likely.length === LIKELY) break;

        const tag = yield* read("findTag", candidate.tagId);

        // The references are every room's, read from one file: only this room's are offered.
        if (
            tag?.kind === "performer" &&
            (tag.ownerId === null || tag.ownerId === auth.userId) &&
            inRoom(tag, auth)
        ) {
            likely.push({ ...candidate, name: tag.name });
        }
    }

    return likely;
}

/**
 * The items most like face `index` of the frame, best first, those the asker can see.
 *
 * A plan (§20 "Reads off the thread"): the source item and every match are one `listByIds` --
 * the rows the tiles' visibility and titles need, without the tile tags `lookupMedia` would add --
 * and the rest are their shown faces and people.
 */
function* faceSearchMatchesReads(
    id: string,
    index: number,
    auth: AuthContext
): ReadPlan<FaceSearchMatches> {
    const row = yield* read("findFaceSearch", id);

    if (!row) {
        throw new NotFoundError("That search has gone. Ask again.");
    }

    mayRead(row, auth);

    const face = storedOf(row.resultJson)[index];
    const listed = yield* read(
        "listByIds",
        [
            ...(row.mediaId !== null ? [row.mediaId] : []),
            ...(face?.matches ?? []).map((match) => match.mediaId),
        ],
        auth.userId,
        auth.accessibleRootIds
    );
    // As tiles without their tags, for the title a tile would show.
    const items = new Map(listed.map((row) => [row.id, toListItem(row)]));

    if (row.mediaId !== null && !items.has(row.mediaId)) {
        throw new NotFoundError("Item not found");
    }

    if (!face) {
        throw new NotFoundError("That face is not on the frame");
    }

    const scoreOf = new Map(face.matches.map((match) => [match.mediaId, match.score]));
    const found = (yield* read(
        "shownFacesAt",
        face.matches.filter((match) => items.has(match.mediaId))
    ))
        .sort((a, b) => scoreOf.get(b.mediaId)! - scoreOf.get(a.mediaId)!)
        .slice(0, FACE_SEARCH_RESULTS);

    const confirmedTags = new Map<string, string>();

    for (const tagId of new Set(found.flatMap((shown) => (shown.tagId ? [shown.tagId] : [])))) {
        const tag = yield* read("findTag", tagId);

        // Somebody's private tag names nobody to anybody else.
        if (tag && (tag.ownerId === null || tag.ownerId === auth.userId)) {
            confirmedTags.set(tagId, tag.name);
        }
    }
    const performers = new Map<string, { tagId: string; name: string }[]>();
    // The person each matched face is in its item, and their clearest few faces there: one query
    // for the page rather than one as each closer look opens.
    const others = new Map<string, FaceSearchMatches["matches"][number]["others"]>();
    // And every face of theirs there, which is what saying who they are is about.
    const everyFace = new Map<string, string[]>();

    for (const theirs of yield* read(
        "appearanceFaces",
        found.flatMap((shown) => (shown.appearanceId ? [shown.appearanceId] : []))
    )) {
        const kept = others.get(theirs.appearanceId) ?? [];

        everyFace.set(theirs.appearanceId, [
            ...(everyFace.get(theirs.appearanceId) ?? []),
            theirs.id,
        ]);

        // One more than shown: the face matched may be among them, and is left out below.
        if (kept.length <= OTHERS) {
            others.set(theirs.appearanceId, [...kept, ...reviewFace(theirs)]);
        }
    }

    for (const tag of yield* read(
        "tagsForMediaIds",
        [...(row.mediaId !== null ? [row.mediaId] : []), ...found.map((shown) => shown.mediaId)],
        auth.userId
    )) {
        if (tag.kind === "performer") {
            performers.set(tag.mediaId, [...(performers.get(tag.mediaId) ?? []), tag]);
        }
    }

    const files = yield* cardFilesReads(
        found.map((shown) => ({ mediaId: shown.mediaId, title: items.get(shown.mediaId)!.title }))
    );

    // Whose each face is: who it is confirmed as, else the item's only performer. With several
    // tagged and none confirmed it could be any of them.
    const matched = found.flatMap((shown) => {
        const score = scoreOf.get(shown.mediaId)!;
        const tagIds = shown.tagId
            ? [shown.tagId]
            : (performers.get(shown.mediaId) ?? []).map((tag) => tag.tagId);

        return tagIds.map((tagId) => ({ tagId, score, firm: tagIds.length === 1 }));
    });
    const tagged =
        row.mediaId !== null ? (performers.get(row.mediaId) ?? []).map((tag) => tag.tagId) : [];

    return {
        likely: yield* likelyPerformersReads(row.mediaId, face, matched, tagged, auth),
        matches: found.flatMap((shown) =>
            reviewFace(shown).map((reviewed) => {
                const name = shown.tagId ? confirmedTags.get(shown.tagId) : undefined;

                return {
                    face: reviewed,
                    title: items.get(shown.mediaId)!.title,
                    score: scoreOf.get(shown.mediaId)!,
                    confirmed: shown.tagId && name ? { tagId: shown.tagId, name } : null,
                    performers: (performers.get(shown.mediaId) ?? []).map(({ tagId, name }) => ({
                        tagId,
                        name,
                    })),
                    others: ((shown.appearanceId ? others.get(shown.appearanceId) : null) ?? [])
                        .filter((other) => other.id !== shown.id)
                        .slice(0, OTHERS),
                    // A face seen once is nobody's person, and is itself all there is to say.
                    faceIds: (shown.appearanceId ? everyFace.get(shown.appearanceId) : null) ?? [
                        shown.id,
                    ],
                    file: files.get(shown.mediaId)!,
                };
            })
        ),
    };
}

export const faceSearchMatches = (
    id: string,
    index: number,
    auth: AuthContext
): FaceSearchMatches => runNow(faceSearchMatchesReads(id, index, auth));

/** `faceSearchMatches` on a reader thread, for the route. */
export const faceSearchMatchesOffThread = (
    id: string,
    index: number,
    auth: AuthContext
): Promise<FaceSearchMatches> => runOffThread(faceSearchMatchesReads(id, index, auth));

const addedFile = (faceId: string, extension: "webp" | "vec"): string =>
    path.resolve(loadConfig().dataDir, addedFaceRelPath(faceId, extension));

const dropAddedFiles = (faceId: string): void => {
    rmSync(addedFile(faceId, "webp"), { force: true });
    rmSync(addedFile(faceId, "vec"), { force: true });
};

/**
 * The files of a face about to be added, taken from what its search kept: the frame, and the face's
 * vector by itself. Written before its row, so a row never names a file that is not there; a row
 * that then fails takes them away (`dropAddedFiles`). Returns the new face's id.
 */
const keepAddedFace = (searchId: string, kept: NonNullable<StoredFace["kept"]>): string => {
    const id = randomUUID();
    const searched = (extension: "webp" | "vec"): string =>
        path.resolve(loadConfig().dataDir, faceFrameRelPath(searchId, extension));

    mkdirSync(path.dirname(addedFile(id, "vec")), { recursive: true });

    try {
        const file = decodeVectorFile(new Uint8Array(readFileSync(searched("vec"))));

        writeFileSync(
            addedFile(id, "vec"),
            encodeVectorFile({
                ...file,
                vectors: [file.vectors[kept.vectorIndex]!],
                representatives: [],
            })
        );
        copyFileSync(searched("webp"), addedFile(id, "webp"));
    } catch (error) {
        dropAddedFiles(id);

        if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ConflictError(ASK_AGAIN);

        throw error;
    }

    return id;
};

/** A search whose frame was not kept: one from before faces could be added, or swept since. */
const ASK_AGAIN = "This face is new here, and its frame was not kept. Ask who it is again.";

/**
 * Say who face `index` of the frame is (§5f "Who is this?"): one decision, in History and undone
 * there. The item asked from is always tagged, and the person on its frame confirmed when it has
 * them already; a face it does not have, or that is said not to be whom it was taken for
 * (`notSame`), is added to it (§5f "A face the scan missed"). The candidates said to be them are
 * tagged and their faces confirmed; those said not to be are refused for the performer — the
 * person, not the item. Only candidates this viewer can see, and only faces on their items.
 */
export const nameFromSearch = (
    id: string,
    index: number,
    decision: FaceSearchName,
    auth: AuthContext
): { tagId: string; name: string; tagged: number; refused: number } => {
    requireAdmin(auth);

    const found = visibleSearch(id, auth);

    // An uploaded picture is nobody's item, and its search is read-only (§14k "Utilities").
    if (found.mediaId === null) {
        throw new ValidationError("A search from an uploaded picture does not name anybody");
    }

    const row = { ...found, mediaId: found.mediaId };
    const face = storedOf(row.resultJson)[index];

    if (!face) {
        throw new NotFoundError("That face is not on the frame");
    }

    if (decision.performer.by === "name" && !normalizeName(decision.performer.name)) {
        throw new ValidationError("A name needs at least one letter or digit");
    }

    const coins = decision.performer.by === "name" && wouldCoin(decision.performer.name, auth);
    const people = visiblePeople(
        decision.people.filter((person) => person.mediaId !== row.mediaId),
        auth
    );
    const atMs = momentOf(row, auth);
    const known = knownAs(row.mediaId, atMs, face);
    // A face added from this frame is this face: there is nobody else it was mistaken for.
    const notSame = decision.notSame === true && !known.added;
    const adding = notSame || known.isNew;

    if (decision.performer.by === "unnamed" && !adding && known.tagId !== null) {
        throw new ConflictError("Somebody has said who this is already. Reload the page.");
    }

    if (adding && !face.kept) {
        throw new ConflictError(ASK_AGAIN);
    }

    const addedId = adding && face.kept ? keepAddedFace(row.id, face.kept) : null;
    const source = known.person && { ...known.person, mediaId: row.mediaId };
    const them = people.filter((person) => person.verdict === "is");
    const notThem = people.filter((person) => person.verdict === "isNot");

    const write = () =>
        faceDecisionRepo.record(
            {
                actor: "user",
                userId: auth.userId,
                verdict: "is",
                tagId: decision.performer.by === "id" ? decision.performer.tagId : null,
                surface: "search",
            },
            () =>
                db.transaction(() => {
                    const tag = performerNamed(decision.performer, auth);

                    if (addedId && face.kept) {
                        faceRepo.addFace({
                            id: addedId,
                            mediaId: row.mediaId,
                            atMs,
                            x: face.x,
                            y: face.y,
                            w: face.w,
                            h: face.h,
                            eyes: face.kept.eyes,
                            score: face.kept.score,
                            width: face.kept.width,
                            height: face.kept.height,
                        });
                    }

                    const tagged = sayWhoTheyAre({
                        tag,
                        them: [
                            ...(addedId
                                ? [
                                      {
                                          mediaId: row.mediaId,
                                          faceIds: [addedId],
                                          shownFaceId: addedId,
                                      },
                                  ]
                                : []),
                            ...(source && !notSame ? [source] : []),
                            ...them,
                        ],
                        // Whom it was taken for is not them, unless that is who they are said to be.
                        notThem: [
                            ...(source && notSame && known.tagId !== tag.id ? [source] : []),
                            ...notThem,
                        ],
                        // The item asked from is tagged whether or not its person was found.
                        alsoTag: [row.mediaId],
                        from: "from Who is this?",
                        userId: auth.userId,
                    });

                    return { tagId: tag.id, name: tag.name, tagged, refused: notThem.length };
                })()
        );
    let result: ReturnType<typeof write>["result"];

    try {
        ({ result } = write());
    } catch (error) {
        if (addedId) dropAddedFiles(addedId);
        throw error;
    }

    confirmationsChanged();

    // A new name: until the rematch, nothing names them, so their Find untagged is empty (§5b).
    if (coins) vocabularyChanged("performer", null);

    return result;
};
