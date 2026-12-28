"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";

import type { FindMatch, FindMatches } from "@private-stock/core";

import { ApiError } from "@/lib/api/client";
import { fetchMatches, type Moment } from "@/lib/api/matches";
import { POSE_LEFT_OUT, asksForSomething, type FindChoice } from "@/lib/findChoice";
import { findVisit } from "@/lib/findVisit";
import type { Carried } from "@/lib/returnTo";

/** How long after landing another press means "not that one" rather than "on from here". */
export const AGAIN_MS = 5_000;
/** How long the frame a leap came from stays up; longer when there is something to read. */
const FROM_MS = 2_000;
const FROM_READING_MS = 4_000;
/** As many as the server will take; the oldest are forgotten first. */
const SKIP_MAX = 200;

/** What a leap went by, in words: the ones on the card and nothing it left out. */
export const wentBy = (
    { person, performers, used, poseLeftOut }: FindMatches,
    asked: FindChoice
): Pick<LeapFrom, "by" | "note"> => {
    const name = performers.find((tag) => tag.tagId === asked.performer)?.name;

    const like = [used.look && "Look", used.pose && "Pose"].filter(Boolean).join(" + ");
    const who =
        person === "same"
            ? (name ?? (performers.length === 1 ? performers[0].name : "Same person"))
            : person === "other" && (like ? "someone else" : "Someone else");
    const notes = [
        // Not while the library is still being read, or every leap for days would say it.
        poseLeftOut !== null &&
            poseLeftOut !== "early" &&
            `${POSE_LEFT_OUT[poseLeftOut]}, so it went by look.`,
        person !== asked.person && "Nobody is tagged there, so it could be anyone.",
    ].filter(Boolean);

    return {
        by: [like, who].filter(Boolean).join(", "),
        note: notes.length > 0 ? notes.join(" ") : null,
    };
};

/** The frame a leap came from, shown over the picture as it lands. */
export interface LeapFrom {
    pictureUrl: string | null;
    by: string;
    /** What was asked for and could not be gone by. */
    note: string | null;
}

/** On to the next item of a run: what the page puts on screen, and how. */
export type ShowMoment = (
    target: Moment,
    /** Set when this is where the run began: how that item stood in its set. */
    home: { carried: Carried | null } | null
) => void;

/**
 * A run of leaps (§5e "Find and leap"): one press to the closest match for the frame on screen,
 * and back again a leap at a time.
 *
 * **Pressed again soon after landing, it tries another match for the same frame**; once it has
 * been watched a while, a press measures from the new one. Counted from the landing, not the
 * press, so a slow opening does not use the time up.
 *
 * Remembers every item of the run and asks for none of them again, or a second leap would go
 * straight back: the nearest frame to B is usually in A. Coming back does not forget either, since
 * going back is mostly not having liked it. Stepping through the set, or anything else that puts
 * another item on screen, ends the run.
 *
 * The run is kept in `findVisit`, since each item it goes to is another page.
 */
export const useLeaps = ({
    mediaId,
    choice,
    carried,
    momentNow,
    onShow,
    onNothing,
}: {
    mediaId: string;
    choice: FindChoice;
    /** How the item on screen stands in the set it was reached through. */
    carried: Carried | null;
    /** The moment on screen, read at the press. */
    momentNow: () => Moment;
    onShow: ShowMoment;
    /** Why there was nowhere to go. */
    onNothing: (why: string) => void;
}) => {
    const mine = findVisit.run?.showing === mediaId ? findVisit.run : null;
    const [from, setFrom] = useState(mine?.from ?? null);
    const here = useRef(true);

    // Landed, or arrived some other way, which ends the run.
    useEffect(() => {
        here.current = true;

        const { run } = findVisit;

        if (run !== null && run.showing !== mediaId) findVisit.run = null;
        else if (run?.again) run.again.until = Date.now() + AGAIN_MS;

        return () => {
            here.current = false;
        };
    }, [mediaId]);

    // The card leaves by itself, counted from the landing as the second press is.
    useEffect(() => {
        if (from === null) return;

        const timer = window.setTimeout(
            () => {
                if (findVisit.run?.from === from) findVisit.run.from = null;
                setFrom(null);
            },
            from.note ? FROM_READING_MS : FROM_MS
        );

        return () => window.clearTimeout(timer);
    }, [from]);

    /** Already on the way to another item, which this page is still up for. */
    const leaving = (): boolean => findVisit.run !== null && findVisit.run.showing !== mediaId;

    /** The moment on screen, still about whoever's pose a leap here followed. */
    const momentHere = (): Moment => ({ ...momentNow(), who: mine?.who });

    /** On to `target`, from `origin`; `retry` keeps the run at the leap it is another try at. */
    const land = (
        target: Moment,
        origin: Moment,
        card: LeapFrom,
        { retry, again }: { retry: boolean; again: boolean }
    ) => {
        const { run } = findVisit;

        findVisit.run = {
            trail: retry ? (run?.trail ?? []) : [...(run?.trail ?? []), origin],
            visited: new Set([...(run?.visited ?? []), origin.id, mediaId, target.id]),
            showing: target.id,
            who: target.who ?? null,
            from: card,
            again: again ? { origin, until: 0 } : null,
            home: run && run.trail.length > 0 ? run.home : carried,
        };
        onShow(target, null);
    };

    const { mutate, isPending } = useMutation({
        mutationFn: ({ origin }: { origin: Moment; retry: boolean }) =>
            fetchMatches(origin, choice, {
                skip: [...new Set([...(findVisit.run?.visited ?? []), mediaId])].slice(-SKIP_MAX),
                limit: 1,
            }),
        onSuccess: (found, { origin, retry }) => {
            // Stepped on while it was being worked out: the answer is about a frame gone by.
            if (!here.current || leaving()) return;

            const [match] = found.matches;

            if (match === undefined) {
                if (findVisit.run) findVisit.run.again = null;
                onNothing("Nowhere left to leap from here.");

                return;
            }

            land(
                match,
                origin,
                { pictureUrl: found.asked.pictureUrl, ...wentBy(found, choice) },
                { retry, again: true }
            );
        },
        onError: (error) => {
            if (!here.current) return;

            onNothing(
                error instanceof ApiError
                    ? error.displayMessage
                    : "The leap didn't work. Try again."
            );
        },
    });

    const leap = () => {
        if (isPending || leaving()) return;

        if (!asksForSomething(choice)) {
            onNothing("Nothing is chosen to match by. Open Find and choose Look or Pose.");

            return;
        }

        const again = findVisit.run?.again ?? null;
        const retry = again !== null && Date.now() < again.until;

        mutate({ origin: retry ? again.origin : momentHere(), retry });
    };

    /** A match chosen in the tray, which is a leap like any other: Back returns from it. */
    const take = (match: FindMatch, card: LeapFrom) => {
        if (!leaving()) land(match, momentHere(), card, { retry: false, again: false });
    };

    const back = () => {
        const { run } = findVisit;
        const step = run?.trail.at(-1);

        if (!run || step === undefined || leaving()) return false;

        findVisit.run = {
            ...run,
            trail: run.trail.slice(0, -1),
            showing: step.id,
            who: step.who ?? null,
            from: null,
            again: null,
        };
        onShow(step, run.trail.length === 1 ? { carried: run.home } : null);

        return true;
    };

    return { leap, take, back, leaping: isPending, count: mine?.trail.length ?? 0, from };
};
