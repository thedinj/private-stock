"use client";

import { useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";

import { attachHeaderPlace, takeHeaderPlace, useHeaderPlace } from "./headerPlaceStore";
import classes from "./HeaderPlace.module.scss";

/**
 * The way back and the way a page plays, in the header (§14b "The viewer's layout"), so a page
 * about one picture can begin with it. On a phone it takes the room of the seal and the room's
 * name; the search stays, and goes anywhere.
 */
export const HeaderPlaceSlot: React.FC = () => (
    <div ref={attachHeaderPlace} className={classes.slot} />
);

interface HeaderPlaceProps {
    back: {
        /** Where it goes, in a word or two: "Videos". */
        label: string;
        href: string;
        /** Instead of the link, where going back is more than an address. */
        onBack?: () => void;
        /** Whether it is where this tab came from, or only the nearest honest place. */
        returning: boolean;
    };
    /** Where this is in its set: "12 of 116". */
    position?: string | null;
    children?: React.ReactNode;
}

export const HeaderPlace: React.FC<HeaderPlaceProps> = ({ back, position, children }) => {
    const { slot } = useHeaderPlace();

    useLayoutEffect(() => takeHeaderPlace(), []);

    if (!slot) return null;

    const words = (
        <>
            <span aria-hidden>←</span>
            <span className={classes.where}>
                {back.returning && <span className={classes.lead}>Back to </span>}
                {back.label}
            </span>
        </>
    );
    const label = back.returning ? `Back to ${back.label}` : back.label;

    return createPortal(
        <>
            {back.onBack ? (
                <button
                    type="button"
                    className={classes.back}
                    onClick={back.onBack}
                    aria-label={label}
                    title={label}
                >
                    {words}
                </button>
            ) : (
                <Link href={back.href} className={classes.back} aria-label={label} title={label}>
                    {words}
                </Link>
            )}
            {position && <span className={classes.position}>{position}</span>}
            {children}
        </>,
        slot
    );
};
