"use client";

import { Text } from "@mantine/core";

import type { MediaDetail } from "@private-stock/core";

import { MiddleEllipsis } from "@/components/MiddleEllipsis";
import { TOUCH_TARGET } from "@/theme";

import classes from "./StageCaption.module.scss";

/**
 * What is on a full screen, across its top while the controls are up (§14b).
 *
 * The question it answers is "who is this" without leaving full screen, so the people are the
 * reason it exists -- but the title leads, as every player people know puts it. The title is cut
 * in the middle (`MiddleEllipsis`): many are GUIDs or camera names, all beginning and end, and a
 * wrapped one would push the people off a phone screen.
 *
 * Something to read, never to press. A name that went to its page would take you out of the full
 * screen this is here to keep you in, and anything on it that took the pointer would catch taps
 * aimed at the picture under it -- which, on a phone, is how the bar comes and goes.
 *
 * Only the tags somebody put on the item: a face that has been recognised but not confirmed is a
 * suggestion, and a suggestion drawn over the picture would read as a fact.
 *
 * Not the rating or the heart: those are in the bar, where they can be pressed, and the two come
 * and go together.
 */
export type StageCaptionContent = {
    title: string;
    /** Who is in it, and its other tags; empty while they are on their way. */
    performers: readonly string[];
    tags: readonly string[];
    /** How many more there are than were named: a list row carries only the first two of each. */
    morePerformers?: number;
    moreTags?: number;
};

/** An item's tags, as the caption wants them. Null while they are on their way. */
export const captionNames = (
    tags: MediaDetail["tags"] | null
): Pick<StageCaptionContent, "performers" | "tags"> => {
    const names = (wanted: boolean) =>
        (tags ?? []).filter((tag) => (tag.kind === "performer") === wanted).map((tag) => tag.name);

    return { performers: names(true), tags: names(false) };
};

/** Past this, the rest are counted rather than named: a line of forty tags is not read. */
const TAGS_SHOWN = 6;

export const StageCaption: React.FC<
    StageCaptionContent & {
        hidden: boolean;
        /** How many controls stand in the top right corner, for the caption to stop short of. */
        cornerButtons?: number;
        ref?: React.Ref<HTMLDivElement>;
    }
> = ({
    title,
    performers,
    tags,
    morePerformers = 0,
    moreTags = 0,
    hidden,
    cornerButtons = 0,
    ref,
}) => {
    const extra = Math.max(0, tags.length - TAGS_SHOWN) + moreTags;

    return (
        <div
            ref={ref}
            className={classes.caption}
            data-hidden={hidden || undefined}
            aria-hidden={hidden}
            style={
                {
                    "--ps-stage-corner": `${cornerButtons * (TOUCH_TARGET + 4)}px`,
                } as React.CSSProperties
            }
        >
            <MiddleEllipsis text={title} fw={600} className={classes.title} />

            {performers.length > 0 && (
                <Text size="sm" fw={500} truncate="end" className={classes.people}>
                    {performers.join(" · ")}
                    {morePerformers > 0 && ` · +${morePerformers} more`}
                </Text>
            )}

            {tags.length > 0 && (
                <Text size="xs" truncate="end" className={classes.tags}>
                    {tags.slice(0, TAGS_SHOWN).join(" · ")}
                    {extra > 0 && ` · +${extra} more`}
                </Text>
            )}
        </div>
    );
};
