import {
    AUTO_PICTURE_MIN_SCORE,
    NotFoundError,
    TAG_PRINTS,
    arrangePrints,
    drawPrints,
    minglePrints,
    printGap,
    printLean,
    rowidShuffleParams,
    seeded,
    shuffleKey,
    type MediaListItem,
    type TagPrint,
    type TagPrintsResponse,
} from "@private-stock/core";
import { read, runOffThread, type ReadPlan, type tagPrintRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { frameUrl, toCapture } from "./frameService";
import { momentsLike } from "./lookService";
import { listPage } from "./mediaService";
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
 * Nothing is read from an original here. A print that needs a frame says so (`TagPrint.frame`), and
 * the page asks for it once it has drawn.
 */

type Pick = tagPrintRepo.PrintPickRow;
type Face = tagPrintRepo.PrintFace;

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

/** The least of the frame's height a face fills to be printed for its own sake. */
const MIN_FACE = 0.15;

/** A face is drawn from this many of an item's best, so its print is not always the same one. */
const FACE_CHOICE = 3;

const focusOf = (face: Face | undefined): TagPrint["focus"] =>
    face ? { x: face.x + face.w / 2, y: face.y + face.h / 2 } : null;

/** The confirmed face nearest a moment, if one is within `reach` of it. */
const faceNear = (faces: readonly Face[], atMs: number | null, reach: number): Face | undefined => {
    const distance = (face: Face): number => Math.abs((face.atMs ?? 0) - (atMs ?? 0));

    return faces
        .filter((face) => distance(face) <= reach)
        .sort((a, b) => distance(a) - distance(b))[0];
};

interface Chosen {
    prints: TagPrint[];
    /** Whether the wildcard goes on the left. */
    flip: boolean;
    /** The tag's typical frame, to find the like of in prints that are still only covers. */
    typical: { mediaId: string; atMs: number } | null;
}

function* chooseReads(tagId: string, seed: number, auth: AuthContext): ReadPlan<Chosen> {
    const tag = yield* read("findTag", tagId);

    if (!tag || !visibleTo(tag, auth)) {
        throw new NotFoundError("Tag not found");
    }

    const viewer = { userId: auth.userId, rootIds: auth.accessibleRootIds };
    const shuffle = rowidShuffleParams(seed);
    // The tag's own run of numbers, so two tags opened on one day do not fall the same way.
    const random = seeded(shuffleKey(`prints:${tagId}`, seed));
    const isPerformer = tag.kind === "performer";

    const picks = yield* read("printPicks", tagId, tag.ownerId, viewer, shuffle, PICK_POOL);
    const others = yield* read("printOthers", tagId, tag.ownerId, viewer, shuffle, OTHER_POOL);
    const faced = isPerformer
        ? yield* read("printFacedItems", tagId, viewer, shuffle, OTHER_POOL)
        : [];
    const auto = yield* read("findTagPicture", tagId, "auto");
    // The item behind the picture beside the name, which would be the same scene twice.
    const beside = (yield* read("tagPictures", [tagId], auth.accessibleRootIds)).get(tagId);
    const spare = beside?.mediaId ?? null;

    const considered = [...new Set([...picks.map((pick) => pick.mediaId), ...others, ...faced])];
    const faces = new Map<string, Face[]>();
    let performers = new Map<string, number>();

    if (isPerformer) {
        for (const face of yield* read("printFaces", tagId, considered)) {
            faces.set(face.mediaId, [...(faces.get(face.mediaId) ?? []), face]);
        }

        performers = yield* read("performerCounts", considered);
    }

    const facesOf = (mediaId: string): Face[] => faces.get(mediaId) ?? [];
    const goodFaces = (mediaId: string): Face[] =>
        facesOf(mediaId).filter(
            (face) => face.score >= AUTO_PICTURE_MIN_SCORE && face.h >= MIN_FACE
        );
    /** Nobody else is tagged on it, so whoever it shows is most likely them. */
    const alone = (mediaId: string): boolean => (performers.get(mediaId) ?? 0) <= 1;
    /** Whether a picture of this pick is of this performer, not of who they are with. */
    const sure = (pick: Pick): boolean =>
        !isPerformer ||
        pick.tagged === 1 ||
        alone(pick.mediaId) ||
        (pick.source === "loved"
            ? goodFaces(pick.mediaId).length > 0
            : faceNear(facesOf(pick.mediaId), pick.atMs, VOUCH_MS) !== undefined);

    const surePicks = picks.filter(sure);
    const usable = (surePicks.length > 0 ? surePicks : picks).filter(
        (pick) => pick.mediaId !== spare
    );
    // A stable sort, so each half keeps the seed's order.
    const general = [...others].sort((a, b) => Number(alone(b)) - Number(alone(a)));
    const withFace = faced.filter((id) => goodFaces(id).length > 0);
    const drawn = drawPrints(
        usable,
        minglePrints(withFace, general, printLean(withFace.length), random).filter(
            (id) => id !== spare
        ),
        random
    );
    const flip = random() < 0.5;

    // Everything that may be printed, hydrated at once: the three, and the spare if they fall short.
    const wanted = [
        ...drawn.map((print) => print.mediaId),
        ...(drawn.length < TAG_PRINTS && spare !== null && considered.includes(spare)
            ? [spare]
            : []),
    ];
    const rows = yield* read("listByIds", wanted, auth.userId, auth.accessibleRootIds);
    const items = new Map((yield* listPage(rows, auth.userId)).map((item) => [item.id, item]));

    /** A still or a clip's opening, as a print. */
    function* ofPick(item: MediaListItem, pick: Pick): ReadPlan<TagPrint | null> {
        const focus = focusOf(faceNear(facesOf(item.id), pick.atMs, FOCUS_MS));

        if (pick.source === "clip") {
            return {
                ...ofItem(item, "clip"),
                key: pick.id,
                frame: "exact",
                atMs: pick.atMs,
                focus,
            };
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

    /** An item's own print: this performer's face on it, else its cover. */
    const ofItem = (item: MediaListItem, why: TagPrint["why"]): TagPrint => ({
        key: item.id,
        mediaId: item.id,
        kind: item.kind,
        title: item.title,
        why,
        frame: "ready",
        url: item.coverUrl,
        fullUrl: null,
        width: item.width,
        height: item.height,
        atMs: null,
        focus: null,
    });
    const ofFace = (item: MediaListItem, face: Face, why: TagPrint["why"]): TagPrint => ({
        ...ofItem(item, why),
        key: `${item.id}:${face.atMs ?? "photo"}`,
        // A photograph's cover is the photograph; a video's face is a moment to be read.
        frame: item.kind === "video" && face.atMs !== null ? "tile" : "ready",
        atMs: item.kind === "video" ? face.atMs : null,
        focus: focusOf(face),
    });

    const prints: TagPrint[] = [];

    for (const { mediaId, pick } of drawn) {
        const item = items.get(mediaId);

        if (!item) continue;

        if (pick && pick.source !== "loved") {
            const print = yield* ofPick(item, pick);

            if (print) prints.push(print);
            continue;
        }

        const best = goodFaces(mediaId).slice(0, FACE_CHOICE);
        const face = best[Math.floor(random() * best.length)];
        const why = pick ? "loved" : "other";

        prints.push(face ? ofFace(item, face, why) : ofItem(item, why));
    }

    /**
     * Other moments of a video already printed, well apart from it and from each other: its own
     * picks, this performer's faces, then the cover's alternates.
     */
    function* moreOf(item: MediaListItem): ReadPlan<void> {
        if (item.kind !== "video") return;

        const candidates: TagPrint[] = [];

        for (const pick of picks) {
            if (pick.mediaId !== item.id || pick.source === "loved") continue;

            const print = yield* ofPick(item, pick);

            if (print) candidates.push(print);
        }

        candidates.push(...goodFaces(item.id).map((face) => ofFace(item, face, "other")));

        for (const poster of yield* read("artifactsForMedia", item.id, ["poster"])) {
            candidates.push({
                ...ofItem(item, "other"),
                key: poster.id,
                url: frameUrl(item.id, poster),
                atMs: poster.atMs,
            });
        }

        const gap = printGap(item.durationMs);

        for (const print of candidates) {
            if (prints.length === TAG_PRINTS) return;

            const crowded = prints.some(
                (other) =>
                    other.key === print.key ||
                    (other.mediaId === print.mediaId &&
                        other.atMs !== null &&
                        print.atMs !== null &&
                        Math.abs(other.atMs - print.atMs) < gap)
            );

            if (!crowded) prints.push(print);
        }
    }

    // The space is filled if anything can fill it: more of what is there, then the spare.
    for (const mediaId of drawn.map((print) => print.mediaId)) {
        const item = items.get(mediaId);

        if (item && prints.length < TAG_PRINTS) yield* moreOf(item);
    }

    const last = spare === null ? undefined : items.get(spare);

    if (last && prints.length < TAG_PRINTS) {
        const [face] = goodFaces(last.id);

        prints.push(face ? ofFace(last, face, "other") : ofItem(last, "other"));
        yield* moreOf(last);
    }

    return {
        prints,
        flip,
        // Only a picture drawn from how the tag's items look has its tile's moment; a stand-in is
        // as arbitrary as the cover it would replace.
        typical:
            !isPerformer && auto?.mediaId && auto.tileAtMs !== null
                ? { mediaId: auto.mediaId, atMs: auto.tileAtMs }
                : null,
    };
}

export const getTagPrints = async (
    tagId: string,
    seed: number,
    auth: AuthContext
): Promise<TagPrintsResponse> => {
    const { prints, flip, typical } = await runOffThread(chooseReads(tagId, seed, auth));
    const isCover = (print: TagPrint): boolean => print.kind === "video" && print.atMs === null;
    const moments = typical
        ? await momentsLike(
              typical,
              prints.filter(isCover).map((print) => print.mediaId)
          )
        : new Map<string, number>();

    return {
        prints: arrangePrints(
            prints.map((print): TagPrint => {
                const atMs = isCover(print) ? moments.get(print.mediaId) : undefined;

                return atMs === undefined ? print : { ...print, frame: "tile", atMs };
            }),
            flip
        ),
    };
};
