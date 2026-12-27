import {
    AUTO_PICTURE_MIN_SCORE,
    NotFoundError,
    PRINT_MIN_FACE,
    TAG_PANELS_OVER_ITEMS,
    TAG_PRINTS,
    arrangePrints,
    drawLeaning,
    drawPrints,
    minglePrints,
    printGap,
    printLean,
    rowidShuffleParams,
    seeded,
    shuffleKey,
    tagPictureAspect,
    type MediaListItem,
    type PrintFrameKind,
    type TagPrint,
    type TagPrintsResponse,
} from "@private-stock/core";
import { read, runOffThread, type ReadPlan, type tagPrintRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { frameUrl, toCapture } from "./frameService";
import { momentsLike } from "./lookService";
import { listPage } from "./mediaService";
import { spriteTileUrl } from "./spriteThumb";
import { picturesReads } from "./tagPictureService";
import { visibleTo } from "./tagService";

/**
 * The three prints at the top of a tag's page (§6 "A tag's prints").
 *
 * `tagPrints.ts` says how three are drawn; this gathers what they are drawn from and finds the
 * picture each one shows. The page's window was the cover of one item at random, and a cover is the
 * most average frame a tenth of the way in: nothing about it was chosen. Here a print is, best
 * first, a still or a clip's opening the viewer picked out, the performer's confirmed face, or the
 * frame most like the tag's typical one -- and a cover only when there is none of those.
 *
 * **A keyword on people is headed by them**: three of the performers or sources it is on, each in a
 * moment of their own, named. `gather` and `pickedPrint` are the same for a tag's own page and for
 * one of a keyword's people.
 *
 * Nothing is read from an original here. Frames the worker read ahead are drawn from first (§6
 * "Prints are read ahead"); a print that needs one it did not says so (`TagPrint.frame`), and the
 * page asks for it once it has drawn.
 */

type Pick = tagPrintRepo.PrintPickRow;
type Face = tagPrintRepo.PrintFace;
type Carrier = tagPrintRepo.PrintCarrierRow;
type Shuffle = ReturnType<typeof rowidShuffleParams>;
type Moment = { mediaId: string; atMs: number };

/** At most this many of the viewer's stills, of their clips and of their loved items weighed. */
const PICK_POOL = 60;

/** Items at large to draw from: many more than three, so the ones that suit come first. */
const OTHER_POOL = 24;

/**
 * How far from a still a confirmed face may be and vouch for it. Faces are found on sprite tiles,
 * seconds apart, so a still is seldom at a face's own moment.
 */
const VOUCH_MS = 5_000;

/** Near enough that the face is where the still shows it, so the print is centered on it. */
const FOCUS_MS = 1_500;

/** A face is drawn from this many of an item's best, so its print is not always the same one. */
const FACE_CHOICE = 3;

/** Of one of a keyword's people, how many items are looked at for something to show. */
const PERSON_ITEMS = 5;

/** How many of a keyword's people are asked before three that have something are settled for. */
const PEOPLE_ASKED = 8;

/** How much more an honored performer or source leads a keyword's page than one only picked from. */
const PEOPLE_WEIGHTS = { honored: 3, favorite: 2, picked: 1 } as const;

const focusOf = (face: Face | undefined): TagPrint["focus"] =>
    face ? { x: face.x + face.w / 2, y: face.y + face.h / 2 } : null;

/** The confirmed face nearest a moment, if one is within `reach` of it. */
const faceNear = (faces: readonly Face[], atMs: number | null, reach: number): Face | undefined => {
    const distance = (face: Face): number => Math.abs((face.atMs ?? 0) - (atMs ?? 0));

    return faces
        .filter((face) => distance(face) <= reach)
        .sort((a, b) => distance(a) - distance(b))[0];
};

const ofItem = (item: MediaListItem, why: TagPrint["why"]): TagPrint => ({
    key: item.id,
    mediaId: item.id,
    kind: item.kind,
    title: item.title,
    person: null,
    why,
    frame: "ready",
    url: item.coverUrl,
    previewUrl: null,
    fullUrl: null,
    width: item.width,
    height: item.height,
    atMs: null,
    focus: null,
});

/** A print of a frame read ahead: at its real moment, where `/still` has it to hand. */
const atReady = (print: TagPrint, mediaId: string, atMs: number): TagPrint => ({
    ...print,
    frame: "ready",
    url: `/api/media/${encodeURIComponent(mediaId)}/still?at=${atMs}`,
    atMs,
});

const ofFace = (
    item: MediaListItem,
    face: Face,
    why: TagPrint["why"],
    from: Material
): TagPrint => {
    const print: TagPrint = {
        ...ofItem(item, why),
        key: `${item.id}:${face.atMs ?? "photo"}`,
        // A photograph's cover is the photograph; a video's face is a moment to be read.
        frame: item.kind === "video" && face.atMs !== null ? "tile" : "ready",
        atMs: item.kind === "video" ? face.atMs : null,
        focus: focusOf(face),
    };
    const ready = print.frame === "tile" ? from.readyAt("face", item.id, face.atMs) : undefined;

    return ready === undefined ? print : atReady(print, item.id, ready);
};

/** What one tag has to be printed from, and which of it is surely of them. */
interface Material {
    picks: Pick[];
    /** Items the viewer loves left out of `picks` for want of a frame; they still count. */
    unlisted: number;
    others: string[];
    /** Items with a confirmed face of theirs large and clear enough to print. */
    withFace: string[];
    /** The real moment of the frame read ahead for a face or a clip's start, if one was. */
    readyAt: (kind: PrintFrameKind, mediaId: string, atMs: number | null) => number | undefined;
    facesOf: (mediaId: string) => Face[];
    /** Theirs large and clear enough to print: the ones that need no reading first. */
    goodFaces: (mediaId: string) => Face[];
    /** Nobody else is tagged on it, so whoever it shows is most likely them. */
    alone: (mediaId: string) => boolean;
    /** Whether a picture of this pick is of this performer, not of who they are with. */
    sure: (pick: Pick) => boolean;
    /** The tag's typical frame, to find the like of in prints that are still only covers. */
    typical: Moment | null;
}

function* gather(
    tag: { id: string; kind: string; ownerId: string | null },
    shuffle: Shuffle,
    auth: AuthContext
): ReadPlan<Material> {
    const viewer = { userId: auth.userId, rootIds: auth.accessibleRootIds };
    const isPerformer = tag.kind === "performer";
    const picks = yield* read("printPicks", tag.id, tag.ownerId, viewer, shuffle, PICK_POOL);
    const others = yield* read("printOthers", tag.id, tag.ownerId, viewer, shuffle, OTHER_POOL);
    const faced = isPerformer
        ? yield* read("printFacedItems", tag.id, viewer, shuffle, OTHER_POOL)
        : [];
    const prepared = isPerformer
        ? yield* read("printReadyItems", tag.id, viewer, shuffle, OTHER_POOL)
        : [];
    const auto = isPerformer ? undefined : yield* read("findTagPicture", tag.id, "auto");
    const faces = new Map<string, Face[]>();
    let performers = new Map<string, number>();
    const considered = [
        ...new Set([...picks.map((pick) => pick.mediaId), ...others, ...faced, ...prepared]),
    ];

    if (isPerformer) {
        for (const face of yield* read("printFaces", tag.id, considered)) {
            faces.set(face.mediaId, [...(faces.get(face.mediaId) ?? []), face]);
        }

        performers = yield* read("performerCounts", considered);
    }

    const readyKey = (kind: PrintFrameKind, mediaId: string, atMs: number): string =>
        `${kind}:${mediaId}:${atMs}`;
    const ready = new Map(
        (yield* read("printReady", considered)).map((row) => [
            readyKey(row.kind, row.mediaId, row.foundAtMs),
            row.atMs,
        ])
    );
    const readyAt: Material["readyAt"] = (kind, mediaId, atMs) =>
        atMs === null ? undefined : ready.get(readyKey(kind, mediaId, atMs));
    /** A photograph's face needs no reading; a video's does unless it was read ahead. */
    const waits = (face: Face): boolean =>
        face.atMs !== null && readyAt("face", face.mediaId, face.atMs) === undefined;
    const facesOf = (mediaId: string): Face[] => faces.get(mediaId) ?? [];
    const goodFaces = (mediaId: string): Face[] =>
        facesOf(mediaId)
            .filter((face) => face.score >= AUTO_PICTURE_MIN_SCORE && face.h >= PRINT_MIN_FACE)
            // A stable sort, so each half stays largest and surest first.
            .sort((a, b) => Number(waits(a)) - Number(waits(b)));
    const alone = (mediaId: string): boolean => (performers.get(mediaId) ?? 0) <= 1;
    /** Whether an item would be printed at a face whose frame has yet to be read. */
    const slow = (mediaId: string): boolean => {
        const [best] = goodFaces(mediaId);

        return best !== undefined && waits(best);
    };
    const withFace = faced.filter((id) => goodFaces(id).length > 0);
    const shown = prepared.filter((id) => goodFaces(id).length > 0 && !slow(id));
    const material: Material = {
        picks,
        unlisted: 0,
        others,
        withFace,
        readyAt,
        facesOf,
        goodFaces,
        alone,
        sure: (pick) =>
            !isPerformer ||
            pick.tagged === 1 ||
            alone(pick.mediaId) ||
            (pick.source === "loved"
                ? goodFaces(pick.mediaId).length > 0
                : faceNear(facesOf(pick.mediaId), pick.atMs, VOUCH_MS) !== undefined),
        // Only a picture drawn from how the tag's items look has its tile's moment; a stand-in is
        // as arbitrary as the cover it would replace.
        typical:
            auto?.mediaId && auto.tileAtMs !== null
                ? { mediaId: auto.mediaId, atMs: auto.tileAtMs }
                : null,
    };

    // Too few read ahead to fill a band from: what is missing is read as the page is looked at.
    // More than three, since one may be the item beside the name.
    if (shown.length <= TAG_PRINTS) return material;

    // Enough: videos whose frame would have to be read give way to those whose is ready.
    const left = [...shown];
    // Each faced photograph keeps its place in the draw, so the two come as often as they did.
    const faster = withFace.flatMap((id) =>
        slow(id) || shown.includes(id) ? left.splice(0, 1) : id
    );
    const quickPicks = picks.filter((pick) => pick.source !== "loved" || !slow(pick.mediaId));
    const listed = new Set(quickPicks.map((pick) => pick.mediaId));

    return {
        ...material,
        picks: quickPicks,
        unlisted: new Set(
            picks.map((pick) => pick.mediaId).filter((mediaId) => !listed.has(mediaId))
        ).size,
        others: others.filter((id) => !slow(id)),
        withFace: [...faster, ...left],
    };
}

/** Items by id, as this viewer may see them. */
function* hydrate(ids: string[], auth: AuthContext): ReadPlan<Map<string, MediaListItem>> {
    const rows = yield* read("listByIds", ids, auth.userId, auth.accessibleRootIds);

    return new Map((yield* listPage(rows, auth.userId)).map((item) => [item.id, item]));
}

/** A still or a clip's opening, as a print. */
function* pickedPrint(
    item: MediaListItem,
    pick: Pick,
    from: Material,
    auth: AuthContext
): ReadPlan<TagPrint | null> {
    const focus = focusOf(faceNear(from.facesOf(item.id), pick.atMs, FOCUS_MS));

    if (pick.source === "clip") {
        const print: TagPrint = {
            ...ofItem(item, "clip"),
            key: pick.id,
            frame: "exact",
            atMs: pick.atMs,
            focus,
        };
        const ready = from.readyAt("clip", item.id, pick.atMs);

        return ready === undefined ? print : atReady(print, item.id, ready);
    }

    const [row] = yield* read("capturesByIds", [pick.id]);

    if (!row) return null;

    const still = toCapture(row, auth);

    return {
        ...ofItem(item, "still"),
        key: still.artifactId,
        url: still.url,
        fullUrl: still.fullUrl,
        width: still.width,
        height: still.height,
        atMs: still.atMs,
        focus,
    };
}

/** An item's print where no still or clip was picked: this performer's face on it, else its cover. */
const plainPrint = (
    item: MediaListItem,
    why: TagPrint["why"],
    from: Material,
    random: () => number
): TagPrint => {
    const good = from.goodFaces(item.id);
    const ready = good.filter((face) => from.readyAt("face", item.id, face.atMs) !== undefined);
    const best = (ready.length > 0 ? ready : good).slice(0, FACE_CHOICE);
    const face = best[Math.floor(random() * best.length)];

    return face ? ofFace(item, face, why, from) : ofItem(item, why);
};

/** Other moments of a video: its own picks, this performer's faces, then the cover's alternates. */
function* momentsOf(item: MediaListItem, from: Material, auth: AuthContext): ReadPlan<TagPrint[]> {
    if (item.kind !== "video") return [];

    const moments: TagPrint[] = [];

    for (const pick of from.picks) {
        if (pick.mediaId !== item.id || pick.source === "loved") continue;

        const print = yield* pickedPrint(item, pick, from, auth);

        if (print) moments.push(print);
    }

    moments.push(...from.goodFaces(item.id).map((face) => ofFace(item, face, "other", from)));

    for (const poster of yield* read("artifactsForMedia", item.id, ["poster"])) {
        moments.push({
            ...ofItem(item, "other"),
            key: poster.id,
            url: frameUrl(item.id, poster),
            atMs: poster.atMs,
        });
    }

    return moments;
}

/** The band as it fills: at most three, none of them another over again. */
class Band {
    readonly prints: TagPrint[] = [];
    /** By print, the typical frame of the tag it was drawn for. */
    readonly typical = new Map<string, Moment>();

    get full(): boolean {
        return this.prints.length >= TAG_PRINTS;
    }

    has(mediaId: string | null): boolean {
        return mediaId !== null && this.prints.some((print) => print.mediaId === mediaId);
    }

    add(print: TagPrint, from: Material, durationMs: number | null = null): boolean {
        const gap = printGap(durationMs);
        const crowded = this.prints.some(
            (other) =>
                other.key === print.key ||
                (other.mediaId !== null &&
                    other.mediaId === print.mediaId &&
                    other.atMs !== null &&
                    print.atMs !== null &&
                    Math.abs(other.atMs - print.atMs) < gap)
        );

        if (this.full || crowded) return false;

        this.prints.push(print);
        if (from.typical) this.typical.set(print.key, from.typical);

        return true;
    }
}

/** One of a keyword's people: what they can be shown by, best first, and more if it falls short. */
interface Person {
    from: Material;
    items: Map<string, MediaListItem>;
    best: TagPrint[];
    /** Items of theirs that may show somebody else: for when there is nothing better anywhere. */
    unsure: TagPrint[];
    named: (print: TagPrint) => TagPrint;
}

function* personReads(
    row: Carrier,
    shuffle: Shuffle,
    auth: AuthContext,
    random: () => number
): ReadPlan<Person> {
    const from = yield* gather(row, shuffle, auth);
    const isPerformer = row.kind === "performer";
    /** Their stills and clips, one to an item; stills are listed first. */
    const picked = new Map<string, Pick>();
    const loved: string[] = [];

    for (const pick of from.picks) {
        if (pick.source === "loved") loved.push(pick.mediaId);
        else if (from.sure(pick) && !picked.has(pick.mediaId)) picked.set(pick.mediaId, pick);
    }

    const plain = [...loved, ...from.withFace, ...from.others];
    const ids = [
        ...new Set([
            ...picked.keys(),
            ...plain.filter((id) => from.goodFaces(id).length > 0),
            ...plain.filter((id) => !isPerformer || from.alone(id)),
        ]),
    ].slice(0, PERSON_ITEMS);
    const rest = from.others.filter((id) => !ids.includes(id)).slice(0, TAG_PRINTS);
    const items = yield* hydrate([...ids, ...rest], auth);
    const why = (id: string): TagPrint["why"] => (loved.includes(id) ? "loved" : "other");
    const best: TagPrint[] = [];

    for (const id of ids) {
        const item = items.get(id);
        const pick = picked.get(id);

        if (!item) continue;

        const print = pick ? yield* pickedPrint(item, pick, from, auth) : null;

        best.push(print ?? plainPrint(item, why(id), from, random));
    }

    const portrait = (yield* picturesReads([row.id], auth)).get(row.id);

    if (portrait) {
        best.push({
            key: `picture:${row.id}`,
            mediaId: portrait.mediaId,
            kind: "image",
            title: row.name,
            person: null,
            why: "other",
            frame: "ready",
            url: portrait.url,
            previewUrl: null,
            fullUrl: null,
            // Only its shape is known, and only its shape is asked for.
            width: Math.round(1_000 * tagPictureAspect(row.kind)),
            height: 1_000,
            atMs: null,
            focus: null,
        });
    }

    return {
        from,
        items,
        best,
        unsure: rest.flatMap((id) => {
            const item = items.get(id);

            return item ? [ofItem(item, why(id))] : [];
        }),
        named: (print) => ({
            ...print,
            person: { tagId: row.id, name: row.name, kind: row.kind },
        }),
    };
}

/**
 * Fills the band with a keyword's people, a different one to each print. Two lean to those the
 * viewer honored, hearted or picked something from. With `more`, and fewer than three people who
 * have anything, theirs go round again: other items first, then other moments.
 */
function* fillWithPeople(
    band: Band,
    people: Carrier[],
    more: boolean,
    shuffle: Shuffle,
    auth: AuthContext,
    random: () => number
): ReadPlan<void> {
    const weights = new Map<string, number>();

    for (const row of people) {
        const weight = row.honored
            ? PEOPLE_WEIGHTS.honored
            : row.favorite
              ? PEOPLE_WEIGHTS.favorite
              : row.picked
                ? PEOPLE_WEIGHTS.picked
                : 0;

        if (weight > 0) weights.set(row.id, weight);
    }

    const ids = people.map((row) => row.id);
    const byId = new Map(people.map((row) => [row.id, row]));
    const asked = [...new Set([...drawLeaning(weights, ids, random), ...ids])];
    const shown: Person[] = [];

    for (const id of asked.slice(0, PEOPLE_ASKED)) {
        if (band.full) return;

        const person = yield* personReads(byId.get(id)!, shuffle, auth, random);
        // Two of them in one video would be one scene twice.
        const print = [...person.best, ...person.unsure].find((each) => !band.has(each.mediaId));

        if (print) band.add(person.named(print), person.from);
        if (print || person.best.length > 0) shown.push(person);
    }

    if (!more) return;

    for (const fresh of [true, false]) {
        const queues: { person: Person; left: TagPrint[] }[] = [];

        for (const person of shown) {
            if (fresh) {
                queues.push({ person, left: [...person.best] });
                continue;
            }

            const left: TagPrint[] = [];

            for (const { mediaId } of person.best) {
                const item = mediaId === null ? undefined : person.items.get(mediaId);

                if (item) left.push(...(yield* momentsOf(item, person.from, auth)));
            }

            queues.push({ person, left: [...left, ...person.unsure] });
        }

        // In turn, so two people share what is left between them.
        while (!band.full && queues.some(({ left }) => left.length > 0)) {
            for (const { person, left } of queues) {
                let print = left.shift();

                while (print) {
                    const item =
                        print.mediaId === null ? undefined : person.items.get(print.mediaId);

                    if (
                        !(fresh && band.has(print.mediaId)) &&
                        band.add(person.named(print), person.from, item?.durationMs)
                    ) {
                        break;
                    }

                    print = left.shift();
                }
            }
        }
    }
}

/** Fills the band from a tag's own items; `people` are a keyword's, for the gaps. */
function* fillWithItems(
    band: Band,
    from: Material,
    /** The item behind the picture beside the name, which would be the same scene twice. */
    spare: string | null,
    people: () => ReadPlan<void>,
    auth: AuthContext,
    random: () => number
): ReadPlan<void> {
    const surePicks = from.picks.filter(from.sure);
    const usable = (surePicks.length > 0 ? surePicks : from.picks).filter(
        (pick) => pick.mediaId !== spare
    );
    // A stable sort, so each half keeps the seed's order.
    const general = [...from.others].sort((a, b) => Number(from.alone(b)) - Number(from.alone(a)));
    const drawn = drawPrints(
        usable,
        minglePrints(from.withFace, general, printLean(from.withFace.length), random).filter(
            (id) => id !== spare
        ),
        random,
        from.unlisted
    );
    const known = [...from.picks.map((pick) => pick.mediaId), ...from.others, ...from.withFace];
    // Everything that may be printed, hydrated at once: the three, and the spare if they fall short.
    const items = yield* hydrate(
        [
            ...drawn.map((print) => print.mediaId),
            ...(drawn.length < TAG_PRINTS && spare !== null && known.includes(spare)
                ? [spare]
                : []),
        ],
        auth
    );

    for (const { mediaId, pick } of drawn) {
        const item = items.get(mediaId);

        if (!item) continue;

        const print =
            pick && pick.source !== "loved"
                ? yield* pickedPrint(item, pick, from, auth)
                : plainPrint(item, pick ? "loved" : "other", from, random);

        if (print) band.add(print, from);
    }

    // The space is filled if anything can fill it: who it is on, more of what is there, the spare.
    if (!band.full) yield* people();

    for (const { mediaId } of drawn) {
        const item = items.get(mediaId);

        if (!item || band.full) continue;

        for (const print of yield* momentsOf(item, from, auth)) {
            band.add(print, from, item.durationMs);
        }
    }

    const last = spare === null ? undefined : items.get(spare);

    if (last && !band.full) {
        const [face] = from.goodFaces(last.id);

        band.add(face ? ofFace(last, face, "other", from) : ofItem(last, "other"), from);

        for (const print of yield* momentsOf(last, from, auth)) {
            band.add(print, from, last.durationMs);
        }
    }
}

interface Chosen {
    prints: TagPrint[];
    /** Whether the wildcard goes on the left. */
    flip: boolean;
    typical: Map<string, Moment>;
}

/** Performers or sources, whichever the keyword is on more of: performers on a tie (§6). */
const oneKind = (people: Carrier[]): Carrier[] => {
    const performers = people.filter((row) => row.kind === "performer");
    const sources = people.filter((row) => row.kind === "source");

    return performers.length >= sources.length ? performers : sources;
};

function* chooseReads(tagId: string, seed: number, auth: AuthContext): ReadPlan<Chosen> {
    const tag = yield* read("findTag", tagId);

    if (!tag || !visibleTo(tag, auth)) {
        throw new NotFoundError("Tag not found");
    }

    const viewer = { userId: auth.userId, rootIds: auth.accessibleRootIds };
    const shuffle = rowidShuffleParams(seed);
    // The tag's own run of numbers, so two tags opened on one day do not fall the same way.
    const random = seeded(shuffleKey(`prints:${tagId}`, seed));
    const flip = random() < 0.5;
    const from = yield* gather(tag, shuffle, auth);
    const people =
        tag.kind === "tag" ? oneKind(yield* read("printCarriers", tagId, viewer, shuffle)) : [];
    const beside = (yield* read("tagPictures", [tagId], auth.accessibleRootIds)).get(tagId);
    const band = new Band();

    // The rule its picture goes by (`shownPicturesReads`), so the two never tell different stories.
    if (people.length > 0 && (from.others.length === 0 || people.length >= TAG_PANELS_OVER_ITEMS)) {
        yield* fillWithPeople(band, people, true, shuffle, auth, random);
    }

    if (!band.full) {
        // Its people were asked already if they had the band to begin with.
        const gaps = band.prints.length === 0 ? people : [];

        yield* fillWithItems(
            band,
            from,
            beside?.mediaId ?? null,
            () => fillWithPeople(band, gaps, false, shuffle, auth, random),
            auth,
            random
        );
    }

    return { prints: band.prints, flip, typical: band.typical };
}

/** A print whose frame has yet to be read, with its sprite tile to show meanwhile. */
const withPreview = (print: TagPrint): TagPrint =>
    print.frame === "ready" || print.mediaId === null || print.atMs === null
        ? print
        : { ...print, previewUrl: spriteTileUrl(print.mediaId, print.atMs, "whole") };

export const getTagPrints = async (
    tagId: string,
    seed: number,
    auth: AuthContext
): Promise<TagPrintsResponse> => {
    const { prints, flip, typical } = await runOffThread(chooseReads(tagId, seed, auth));
    /** Covers to be replaced by the moment most like their tag's typical frame, by that frame. */
    const covers = new Map<string, { like: Moment; mediaIds: string[] }>();
    const likeOf = (print: TagPrint): Moment | undefined =>
        print.kind === "video" && print.atMs === null ? typical.get(print.key) : undefined;

    for (const print of prints) {
        const like = likeOf(print);

        if (!like || print.mediaId === null) continue;

        const key = `${like.mediaId}:${like.atMs}`;

        covers.set(key, {
            like,
            mediaIds: [...(covers.get(key)?.mediaIds ?? []), print.mediaId],
        });
    }

    const moments = new Map<string, number>();

    // One after another: each reads vectors from the disk the videos are on.
    for (const { like, mediaIds } of covers.values()) {
        for (const [mediaId, atMs] of await momentsLike(like, mediaIds)) moments.set(mediaId, atMs);
    }

    return {
        prints: arrangePrints(
            prints.map((print): TagPrint => {
                const atMs =
                    likeOf(print) && print.mediaId !== null
                        ? moments.get(print.mediaId)
                        : undefined;

                return withPreview(atMs === undefined ? print : { ...print, frame: "tile", atMs });
            }),
            flip
        ),
    };
};
