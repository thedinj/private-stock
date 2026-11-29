import { z } from "zod";

/**
 * The neighbourhood (§5e "The jump and the neighbourhood"): what is near the moment on screen,
 * scored across look and tags.
 *
 * Pure: the service finds each candidate's look rank and the tags it shares with the centre, and
 * this decides how much each is worth and which make the rings.
 *
 * **The weights are a starting point to tune.** They were set on 2026-11-29 from the production
 * library's ratings: among pairs of videos where one is rated 4 or 5, the share where the other
 * is too was 21% at random, 30% sharing a performer, 48% sharing a keyword (69% counting the one
 * keyword that is effectively "liked"), and about 28% sharing a source, which disagreed source by
 * source. Look did not follow ratings at any closeness (21-23%), so its weight is a choice about
 * what the feature is for, not a measurement: the best look match counts a little more than one
 * shared keyword. Each tag weight is roughly the logarithm of its lift.
 */

export const neighbourhoodModes = ["all", "look", "tags", "performer"] as const;
export const neighbourhoodModeSchema = z.enum(neighbourhoodModes);
export type NeighbourhoodMode = z.infer<typeof neighbourhoodModeSchema>;

export interface NeighbourWeights {
    look: number;
    keyword: number;
    performer: number;
    source: number;
}

/** What one shared keyword is worth: ln(2.3), the lift a shared keyword showed. */
export const KEYWORD_WEIGHT = 0.8;
/** What a shared performer is worth: ln(1.45). */
export const PERFORMER_WEIGHT = 0.4;
/** What a shared source is worth: ln(1.4), from three sources that disagreed. A placeholder. */
export const SOURCE_WEIGHT = 0.3;
/** What the best look match is worth. A choice, not a measurement (above). */
export const LOOK_WEIGHT = 1;

/** Shared keywords past this many add nothing: two in common is already a strong signal. */
export const KEYWORD_CAP = 2;

/**
 * Where on the look ranking a candidate starts to count, as a fraction of the library: 0.9
 * counts only the best tenth, rising from 0 there to 1 at the best match. The raw scores are
 * bunched together (random pairs span 0.79-0.99), so rank is what separates them.
 */
export const LOOK_FLOOR = 0.9;

/** A look this close (of the term's 0-1) is named as a reason, "looks alike". */
export const LOOK_REASON = 0.5;

/**
 * A sliver of look in every mode, so that equal tag scores -- every video of one performer --
 * come out best look first rather than in whatever order the database answered.
 */
export const LOOK_TIEBREAK = 0.01;

export const NEIGHBOURHOOD_WEIGHTS: Record<NeighbourhoodMode, NeighbourWeights> = {
    all: {
        look: LOOK_WEIGHT,
        keyword: KEYWORD_WEIGHT,
        performer: PERFORMER_WEIGHT,
        source: SOURCE_WEIGHT,
    },
    look: { look: LOOK_WEIGHT, keyword: 0, performer: 0, source: 0 },
    tags: { look: 0, keyword: KEYWORD_WEIGHT, performer: PERFORMER_WEIGHT, source: SOURCE_WEIGHT },
    performer: { look: 0, keyword: 0, performer: 1, source: 0 },
};

/** How many make the first ring, and how many each of them brings on the second. */
export const RING_SIZE = 7;
export const RING_CHILDREN = 2;

/**
 * At most this many of the first ring may be there for their tags rather than their look, so
 * that "all" never turns into one performer's list.
 */
export const RING_TAG_LED_MAX = 4;

export const neighbourReasons = ["look", "keyword", "performer", "source"] as const;
export type NeighbourReason = (typeof neighbourReasons)[number];

export interface NeighbourCandidate {
    mediaId: string;
    /** Where it ranks by look against the centre's moment: 1 the best, 0 the worst. */
    lookPercentile: number;
    performer: number;
    source: number;
    keyword: number;
}

export interface ScoredNeighbour {
    mediaId: string;
    score: number;
    /** The part of the score the look gave, and the part the tags gave. */
    lookPart: number;
    tagPart: number;
    /** What it has in common with the centre, strongest first. */
    reasons: NeighbourReason[];
}

/** 0 below `LOOK_FLOOR`, rising to 1 at the best match. */
export const lookTerm = (percentile: number): number =>
    Math.max(0, (percentile - LOOK_FLOOR) / (1 - LOOK_FLOOR));

export const scoreNeighbour = (
    candidate: NeighbourCandidate,
    weights: NeighbourWeights
): ScoredNeighbour => {
    const look = lookTerm(candidate.lookPercentile);
    const parts: [NeighbourReason, number][] = [
        ["keyword", weights.keyword * Math.min(candidate.keyword, KEYWORD_CAP)],
        ["performer", weights.performer * Math.min(candidate.performer, 1)],
        ["source", weights.source * Math.min(candidate.source, 1)],
    ];
    const tagPart = parts.reduce((sum, [, value]) => sum + value, 0);
    const lookPart = weights.look * look;
    const reasons = [
        ...(weights.look > 0 && look >= LOOK_REASON ? [["look", lookPart] as const] : []),
        ...parts.filter(([, value]) => value > 0),
    ]
        .sort((a, b) => b[1] - a[1])
        .map(([reason]) => reason);

    return {
        mediaId: candidate.mediaId,
        score: lookPart + tagPart + LOOK_TIEBREAK * candidate.lookPercentile,
        lookPart,
        tagPart,
        reasons,
    };
};

/**
 * The best `size` of the candidates, keeping to the mode's rules.
 *
 * A candidate with nothing in common counts for nothing: below the look floor and sharing no
 * tag the mode weighs, it is not near, whatever the ordering says. In "all", at most
 * `tagLedMax` may be there more for their tags than their look.
 */
export const pickNeighbours = (
    candidates: NeighbourCandidate[],
    mode: NeighbourhoodMode,
    size: number,
    tagLedMax = mode === "all" ? RING_TAG_LED_MAX : size
): ScoredNeighbour[] => {
    const weights = NEIGHBOURHOOD_WEIGHTS[mode];
    const scored = candidates
        .map((candidate) => scoreNeighbour(candidate, weights))
        .filter((neighbour) => neighbour.lookPart + neighbour.tagPart > 0)
        .sort((a, b) => b.score - a.score);
    const picked: ScoredNeighbour[] = [];
    let tagLed = 0;

    for (const neighbour of scored) {
        if (picked.length === size) break;

        const ledByTags = neighbour.tagPart > neighbour.lookPart;

        if (ledByTags && tagLed === tagLedMax) continue;
        if (ledByTags) tagLed += 1;
        picked.push(neighbour);
    }

    return picked;
};

export const neighbourhoodQuerySchema = z.object({
    at: z.coerce.number().int().min(0).optional(),
    mode: neighbourhoodModeSchema.default("all"),
});
export type NeighbourhoodQuery = z.infer<typeof neighbourhoodQuerySchema>;

export const neighbourNodeSchema = z.object({
    id: z.string(),
    /** The moment it opens at: where it matched, or its best-matching moment for a tag match. */
    atMs: z.number().int().nullable(),
    title: z.string(),
    /** The square of the sprite tile at `atMs`, or null without one -- then `coverUrl`. */
    thumbUrl: z.string().nullable(),
    coverUrl: z.string().nullable(),
    /** The viewer's own rating, shown and never used (§5e). */
    rating: z.number().nullable(),
    reasons: z.array(z.enum(neighbourReasons)),
});
export type NeighbourNode = z.infer<typeof neighbourNodeSchema>;

export const neighbourhoodSchema = z.object({
    centre: neighbourNodeSchema,
    ring: z.array(neighbourNodeSchema.extend({ children: z.array(neighbourNodeSchema) })),
    /** Whether the centre carries any tag the tag modes could use. */
    centreHasTags: z.boolean(),
    centreHasPerformer: z.boolean(),
});
export type Neighbourhood = z.infer<typeof neighbourhoodSchema>;
