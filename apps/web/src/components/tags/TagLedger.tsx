"use client";

import Link from "next/link";
import { Box } from "@mantine/core";

import type { TagProfile } from "@private-stock/core";

import { tagClipsHref } from "@/lib/tagBrowseView";

import { TagRatingLine } from "./TagRatingLine";
import classes from "./TagLedger.module.scss";

/**
 * A tag's facts in one strip under its window (§6 "The tag page's ledger"): how many of each
 * kind, your ratings, what you have never opened, and when the latest came in.
 *
 * Each is a way into the grid of just those, as the counts were. A fact with nothing to say is
 * left out rather than shown as nought: it cannot be clicked into, and it is not news.
 */

/** A day the way the ledger says it: "14 Dec", with the year only when it is not this one. */
const shortDay = (value: string): string => {
    const date = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
    const thisYear = date.getFullYear() === new Date().getFullYear();

    return date.toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        ...(thisYear ? {} : { year: "numeric" }),
    });
};

const Fact: React.FC<{ value: string; label: string; href: string }> = ({ value, label, href }) => (
    <Link href={href} className={classes.fact}>
        <span className={classes.value}>{value}</span>
        <span className={classes.label}>{label}</span>
    </Link>
);

export const TagLedger: React.FC<{ profile: TagProfile }> = ({ profile }) => {
    const { tag, videoCount, imageCount, clipCount, ratings, latestAddedAt } = profile;
    const grid = (extra: Record<string, string>) =>
        `/?${new URLSearchParams({ view: "grid", tags: tag.id, ...extra }).toString()}`;
    const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);
    const { mine, room } = ratings;

    return (
        <Box className={classes.ledger}>
            {videoCount > 0 && (
                <Fact
                    value={videoCount.toLocaleString()}
                    label={plural(videoCount, "video", "videos")}
                    href={grid({ kind: "video" })}
                />
            )}
            {imageCount > 0 && (
                <Fact
                    value={imageCount.toLocaleString()}
                    label={plural(imageCount, "photo", "photos")}
                    href={grid({ kind: "image" })}
                />
            )}
            {clipCount > 0 && (
                <Fact
                    value={clipCount.toLocaleString()}
                    label={plural(clipCount, "your clip", "your clips")}
                    href={tagClipsHref(tag.id)}
                />
            )}
            {videoCount > 0 && mine.unwatched > 0 && (
                <Fact
                    value={mine.unwatched.toLocaleString()}
                    label="never watched"
                    href={grid({ kind: "video", watched: "never" })}
                />
            )}
            {latestAddedAt && (
                <Fact
                    value={shortDay(latestAddedAt)}
                    label="latest added"
                    href={grid(videoCount > 0 ? { kind: "video" } : { kind: "image" })}
                />
            )}
            {/* The histogram opens from here, as it did from the bar. */}
            {videoCount > 0 && mine.rated > 0 && (
                <Box className={classes.ratings}>
                    <TagRatingLine
                        counts={mine.counts}
                        rated={mine.rated}
                        average={mine.average}
                        room={room}
                        videoCount={videoCount}
                        href={(n) =>
                            grid({
                                kind: "video",
                                minRating: String(n),
                                maxRating: String(n),
                            })
                        }
                    />
                </Box>
            )}
        </Box>
    );
};
