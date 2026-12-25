import { vectorSimilarity } from "./embedding.js";
import { closestNames, comparableName, type ComparableName } from "./nameLikeness.js";

/**
 * One person, two tags (§5f "One person, two tags"): pairs of performers who may be one person
 * under two names, for an administrator to merge or keep apart. Four detectors, because on the
 * production library each found duplicates the others could not see. The worker runs them after
 * each references run; the pairs are what it stores, and nothing is merged by itself.
 */

/** Two references at least this alike, each the other's nearest, may be one person. */
export const SAME_PERSON_FACE_LINE = 0.6;

/**
 * Two references this far apart are two people, whatever their items say: a pair the other two
 * detectors would find is dropped. Measured: the partners that share most items sit near 0.
 */
export const SAME_PERSON_APART_LINE = 0.3;

/** Items it takes for the item detectors to say anything. */
export const SAME_PERSON_MIN_ITEMS = 2;

/** "No face of its own": the share of a tag's items with people that the other tag's face is on. */
export const SAME_PERSON_COVER_SHARE = 0.5;

export const samePersonKinds = ["faces", "noOwnFace", "onePerson", "names"] as const;
export type SamePersonKind = (typeof samePersonKinds)[number];

/** A performer of the library, in its room. */
export interface SamePersonPerformer {
    tagId: string;
    domain: string;
    /** What they go by, aliases included; none for one known only by a label. */
    names: readonly string[];
}

/** A performer's face reference, as the references run keeps it: a unit vector. */
export interface SamePersonAnchor {
    tagId: string;
    centre: Float32Array;
}

/**
 * One person in one item (§5f "A person in a video"), and who they are taken to be: a performer a
 * face of theirs is confirmed as, else the performer the item carries that they look like at
 * `TAG_SETTLES_LINE` (§5f "Settled by a tag"); null for nobody.
 */
export interface SamePersonPerson {
    mediaId: string;
    claim: string | null;
}

export interface SamePersonInput {
    performers: readonly SamePersonPerformer[];
    anchors: readonly SamePersonAnchor[];
    /** Library performer tags on listable items. */
    tagged: readonly { mediaId: string; tagId: string }[];
    people: readonly SamePersonPerson[];
}

/**
 * A pair found. `tagId` is the one the evidence is about -- the one without a face of their own,
 * or the smaller -- and `otherTagId` the one they may be. `items` of `outOf` is the evidence in
 * items; `similarity` how alike the two references are, where both have one.
 */
export interface SamePersonFinding {
    tagId: string;
    otherTagId: string;
    domain: string;
    kind: SamePersonKind;
    similarity: number | null;
    items: number | null;
    outOf: number | null;
}

/** The pair's key, whichever way round: the decisions are about the pair, not its order. */
export const samePersonKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

const round = (value: number): number => Math.round(value * 1000) / 1000;

const push = <K, V>(map: Map<K, V[]>, key: K, value: V): void => {
    const list = map.get(key);

    if (list) list.push(value);
    else map.set(key, [value]);
};

/**
 * Every pair the four detectors find, one finding a pair -- the strongest detector's -- most
 * convincing first.
 */
export const findSamePersonPairs = (input: SamePersonInput): SamePersonFinding[] => {
    const domainOf = new Map(input.performers.map((p) => [p.tagId, p.domain]));
    const anchorOf = new Map(
        input.anchors.filter((a) => domainOf.has(a.tagId)).map((a) => [a.tagId, a.centre])
    );
    const itemsOf = new Map<string, Set<string>>();
    const tagsOn = new Map<string, Set<string>>();

    for (const { mediaId, tagId } of input.tagged) {
        if (!domainOf.has(tagId)) continue;

        (itemsOf.get(tagId) ?? itemsOf.set(tagId, new Set()).get(tagId)!).add(mediaId);
        (tagsOn.get(mediaId) ?? tagsOn.set(mediaId, new Set()).get(mediaId)!).add(tagId);
    }

    const peopleOn = new Map<string, (string | null)[]>();

    for (const person of input.people) {
        if (tagsOn.has(person.mediaId)) push(peopleOn, person.mediaId, person.claim);
    }

    const similarity = (a: string, b: string): number | null => {
        const ca = anchorOf.get(a);
        const cb = anchorOf.get(b);

        return ca && cb ? round(vectorSimilarity(ca, cb)) : null;
    };

    // Two people on one item, one claimed by each: they are two, whatever else is said.
    const apart = new Set<string>();

    for (const claims of peopleOn.values()) {
        const claimed = [...new Set(claims.filter((c): c is string => c !== null))];

        for (let i = 0; i < claimed.length; i += 1) {
            for (let j = i + 1; j < claimed.length; j += 1) {
                apart.add(samePersonKey(claimed[i], claimed[j]));
            }
        }
    }

    const found = new Map<string, SamePersonFinding>();
    const offer = (finding: SamePersonFinding): void => {
        const key = samePersonKey(finding.tagId, finding.otherTagId);

        if (apart.has(key) || found.has(key)) return;

        // Faces far apart are two people, for the detectors that only count items.
        if (
            finding.kind !== "faces" &&
            finding.similarity !== null &&
            finding.similarity < SAME_PERSON_APART_LINE
        ) {
            return;
        }

        found.set(key, finding);
    };
    const smallerFirst = (a: string, b: string): [string, string] => {
        const na = itemsOf.get(a)?.size ?? 0;
        const nb = itemsOf.get(b)?.size ?? 0;

        return na < nb || (na === nb && a < b) ? [a, b] : [b, a];
    };

    // 1. Two references alike, each the other's nearest, in one room.
    const nearest = new Map<string, { tagId: string; score: number }>();

    for (const [a, ca] of anchorOf) {
        let best: { tagId: string; score: number } | null = null;

        for (const [b, cb] of anchorOf) {
            if (a === b || domainOf.get(a) !== domainOf.get(b)) continue;

            const score = vectorSimilarity(ca, cb);

            if (!best || score > best.score) best = { tagId: b, score };
        }

        if (best) nearest.set(a, best);
    }

    for (const [a, best] of [...nearest].sort((x, y) => y[1].score - x[1].score)) {
        if (best.score < SAME_PERSON_FACE_LINE || nearest.get(best.tagId)?.tagId !== a) continue;

        const [tagId, otherTagId] = smallerFirst(a, best.tagId);

        offer({
            tagId,
            otherTagId,
            domain: domainOf.get(a)!,
            kind: "faces",
            similarity: round(best.score),
            items: null,
            outOf: null,
        });
    }

    // 2. No face of their own: on their items with people, nobody is them, everybody is claimed
    // by another tag on the item, and one other tag claims somebody on most of them.
    const covered: SamePersonFinding[] = [];

    for (const [a, items] of itemsOf) {
        let withPeople = 0;
        let own = false;
        const cover = new Map<string, number>();

        for (const mediaId of items) {
            const claims = peopleOn.get(mediaId);

            if (!claims || claims.length === 0) continue;

            withPeople += 1;

            if (claims.includes(a)) {
                own = true;
                break;
            }

            if (claims.includes(null)) continue;

            const on = tagsOn.get(mediaId)!;

            for (const b of new Set(claims as string[])) {
                if (on.has(b)) cover.set(b, (cover.get(b) ?? 0) + 1);
            }
        }

        if (own || withPeople < SAME_PERSON_MIN_ITEMS) continue;

        const top = [...cover]
            .filter(([b]) => domainOf.get(b) === domainOf.get(a))
            .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0];

        if (
            !top ||
            top[1] < SAME_PERSON_MIN_ITEMS ||
            top[1] / withPeople < SAME_PERSON_COVER_SHARE
        ) {
            continue;
        }

        covered.push({
            tagId: a,
            otherTagId: top[0],
            domain: domainOf.get(a)!,
            kind: "noOwnFace",
            similarity: similarity(a, top[0]),
            items: top[1],
            outOf: withPeople,
        });
    }

    covered
        .sort((x, y) => y.items! / y.outOf! - x.items! / x.outOf! || y.items! - x.items!)
        .forEach(offer);

    // 3. Shared items with one person on screen, and none with more.
    const shared = new Map<string, { one: number; more: number }>();

    for (const [mediaId, tags] of tagsOn) {
        if (tags.size < 2) continue;

        const claims = peopleOn.get(mediaId) ?? [];

        if (claims.length === 0) continue;

        const ids = [...tags].sort();

        for (let i = 0; i < ids.length; i += 1) {
            for (let j = i + 1; j < ids.length; j += 1) {
                if (domainOf.get(ids[i]) !== domainOf.get(ids[j])) continue;

                const key = samePersonKey(ids[i], ids[j]);
                const counts = shared.get(key) ?? { one: 0, more: 0 };
                const claim = claims[0];

                if (claims.length > 1) counts.more += 1;
                // The one person is somebody else: it says nothing about these two.
                else if (claim === null || claim === ids[i] || claim === ids[j]) counts.one += 1;

                shared.set(key, counts);
            }
        }
    }

    const onePerson: SamePersonFinding[] = [];

    for (const [key, counts] of shared) {
        if (counts.one < SAME_PERSON_MIN_ITEMS || counts.more > 0) continue;

        const [x, y] = key.split("|");
        const [tagId, otherTagId] = smallerFirst(x, y);

        onePerson.push({
            tagId,
            otherTagId,
            domain: domainOf.get(tagId)!,
            kind: "onePerson",
            similarity: similarity(tagId, otherTagId),
            items: counts.one,
            outOf: itemsOf.get(tagId)?.size ?? 0,
        });
    }

    onePerson
        .sort((x, y) => y.items! / y.outOf! - x.items! / x.outOf! || y.items! - x.items!)
        .forEach(offer);

    // 4. Names alike, whatever they are on. Those whose faces are alike too come first, then those
    // on items together, then the closest names; faces far apart are dropped by `offer`.
    const named = new Map<string, { tagId: string; names: ComparableName[] }[]>();

    for (const { tagId, domain, names } of input.performers) {
        if (names.length > 0) push(named, domain, { tagId, names: names.map(comparableName) });
    }

    const alike: { finding: SamePersonFinding; together: number; likeness: number }[] = [];

    for (const [domain, room] of named) {
        for (let i = 0; i < room.length; i += 1) {
            for (let j = i + 1; j < room.length; j += 1) {
                const closest = closestNames(room[i].names, room[j].names);

                if (!closest) continue;

                const [tagId, otherTagId] = smallerFirst(room[i].tagId, room[j].tagId);
                const theirs = itemsOf.get(otherTagId);

                alike.push({
                    finding: {
                        tagId,
                        otherTagId,
                        domain,
                        kind: "names",
                        similarity: similarity(tagId, otherTagId),
                        items: null,
                        outOf: null,
                    },
                    together: [...(itemsOf.get(tagId) ?? [])].filter((id) => theirs?.has(id))
                        .length,
                    likeness: closest.likeness,
                });
            }
        }
    }

    alike
        .sort(
            (x, y) =>
                (y.finding.similarity ?? 0) - (x.finding.similarity ?? 0) ||
                y.together - x.together ||
                y.likeness - x.likeness
        )
        .forEach(({ finding }) => offer(finding));

    return [...found.values()];
};
