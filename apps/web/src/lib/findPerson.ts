"use client";

import { useCallback, useState } from "react";
import { z } from "zod";

import { findPersonSchema } from "@private-stock/core";

import { roomKey } from "./activeDomain";

/**
 * Who Find and Leap may offer (§5e "Find and leap"), kept for this device and room: `c` goes by
 * it with the tray closed, so it has to be the same one the tray last showed.
 */
const choiceSchema = z.object({
    person: findPersonSchema,
    /** With `same`, one of several performers; null is any of them. */
    performer: z.string().nullable(),
});
export type FindPersonChoice = z.infer<typeof choiceSchema>;

const ANYONE: FindPersonChoice = { person: "any", performer: null };
const key = (): string => roomKey("ps:findPerson");

const read = (): FindPersonChoice => {
    try {
        const parsed = choiceSchema.safeParse(JSON.parse(localStorage.getItem(key()) ?? "null"));

        return parsed.success ? parsed.data : ANYONE;
    } catch {
        return ANYONE;
    }
};

export const useFindPerson = (): [FindPersonChoice, (next: FindPersonChoice) => void] => {
    // Read at once: nothing the server draws depends on it, and the tray, open as the next item
    // arrives, would ask for anyone first.
    const [choice, setChoice] = useState(read);

    const choose = useCallback((next: FindPersonChoice) => {
        setChoice(next);

        try {
            localStorage.setItem(key(), JSON.stringify(next));
        } catch {
            // It holds for this page, and starts from anyone next time.
        }
    }, []);

    return [choice, choose];
};
