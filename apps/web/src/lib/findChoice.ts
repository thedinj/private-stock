"use client";

import { useCallback, useState } from "react";
import { z } from "zod";

import { findPersonSchema, type FindMatches } from "@private-stock/core";

import { roomKey } from "./activeDomain";

/**
 * What a match has to be like, and who may be in it (§5e "Find and leap"), kept for this device
 * and room: `c` goes by it with the tray closed, so it has to be the same one the tray last showed.
 */
const choiceSchema = z.object({
    // Both to begin with: together they did better than either alone (§5e "Same pose").
    look: z.boolean().default(true),
    pose: z.boolean().default(true),
    person: findPersonSchema,
    /** With `same`, one of several performers; null is any of them. */
    performer: z.string().nullable(),
});
export type FindChoice = z.infer<typeof choiceSchema>;

const START: FindChoice = { look: true, pose: true, person: "any", performer: null };
// Named for when who was all there was to choose; kept, so nobody's choice is lost.
const key = (): string => roomKey("ps:findPerson");

const read = (): FindChoice => {
    try {
        const parsed = choiceSchema.safeParse(JSON.parse(localStorage.getItem(key()) ?? "null"));

        return parsed.success ? parsed.data : START;
    } catch {
        return START;
    }
};

export const useFindChoice = (): [FindChoice, (next: FindChoice) => void] => {
    // Read at once: nothing the server draws depends on it, and the tray, open as the next item
    // arrives, would ask for something else first.
    const [choice, setChoice] = useState(read);

    const choose = useCallback((next: FindChoice) => {
        setChoice(next);

        try {
            localStorage.setItem(key(), JSON.stringify(next));
        } catch {
            // It holds for this page, and starts from the beginning next time.
        }
    }, []);

    return [choice, choose];
};

/** Whether there is anything to go by. */
export const asksForSomething = ({ look, pose, person }: FindChoice): boolean =>
    look || pose || person !== "any";

/** Why a pose asked for was left out, to follow "so these go by look" or the like. */
export const POSE_LEFT_OUT: Record<NonNullable<FindMatches["poseLeftOut"]>, string> = {
    early: "Too few poses have been read yet",
    unread: "Poses aren't read here yet",
    none: "No clear pose there",
};
