"use client";

import Link from "next/link";

import { ratingTier } from "@private-stock/core";

import { histogramColumns } from "@/lib/ratingHistogram";

import classes from "./RatingHistogram.module.scss";

/**
 * The viewer's ratings of a tag's videos, 1★ to 5★, against the room's (§6 "A tag's ratings").
 *
 * Five brass columns, and behind each a hairline ghost: the room's ratings drawn at the tag's
 * size (`histogramColumns`), so a column standing clear of its ghost is a rating this tag gets
 * more often than everything else does. Descriptive, like Insights (§14i): only what the person
 * already said.
 *
 * Each column is a link to the tag's videos at that rating, when the caller gives one -- the
 * whole column's height, not the bar, so a short bar is still a full-size target.
 *
 * `quiet` is the peek card's: short, muted, no links and no finger-sized columns -- a glance at
 * the shape beside the figures, not a control (2026-12-10).
 */
interface RatingHistogramProps {
    /** Ratings at 1★ to 5★. */
    counts: number[];
    /** The room's, for the ghost. */
    room?: number[];
    /** Where a column leads, by its stars. */
    href?: (stars: number) => string;
    /** The column box's height in pixels. */
    height?: number;
    /** Muted and small, for a glance: never with `href`. */
    quiet?: boolean;
}

export const RatingHistogram: React.FC<RatingHistogramProps> = ({
    counts,
    room,
    href,
    height = 64,
    quiet = false,
}) => {
    const columns = histogramColumns(counts, room);
    const summary = columns.map((column, index) => `${index + 1}★: ${column.count}`).join(", ");

    return (
        <div className={classes.histogram} data-quiet={quiet || undefined}>
            <div
                className={classes.columns}
                style={{ height }}
                role={href ? undefined : "img"}
                aria-label={href ? undefined : `Your ratings. ${summary}`}
            >
                {columns.map((column, index) => {
                    const stars = index + 1;
                    const title = `${column.count} rated ${stars}★ · ${ratingTier(stars)?.title ?? ""}`;
                    const body = (
                        <>
                            {column.ghost !== null && (
                                <span
                                    className={classes.ghost}
                                    style={{ height: `${column.ghost}%` }}
                                />
                            )}
                            <span className={classes.bar} style={{ height: `${column.height}%` }} />
                        </>
                    );

                    return href && column.count > 0 ? (
                        <Link
                            key={stars}
                            href={href(stars)}
                            className={classes.column}
                            title={title}
                            aria-label={title}
                        >
                            {body}
                        </Link>
                    ) : (
                        <span key={stars} className={classes.column} title={title}>
                            {body}
                        </span>
                    );
                })}
            </div>
            <div className={classes.labels} aria-hidden>
                {columns.map((_column, index) => (
                    <span key={index}>{index + 1}★</span>
                ))}
            </div>
        </div>
    );
};
