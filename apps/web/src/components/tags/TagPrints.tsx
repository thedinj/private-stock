"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ActionIcon, Box } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";

import type { TagPrint } from "@private-stock/core";

import { DieGlyph } from "@/components/media/Glyph";
import { faceMomentsQuery, matchedMoment } from "@/lib/api/faces";
import { useTagPrints } from "@/lib/api/tags";
import { printAspect, printPosition } from "@/lib/printFrame";
import { rememberReturn } from "@/lib/returnTo";
import { useTagSeed } from "@/lib/useTagSeed";

import classes from "./TagPrints.module.scss";

/**
 * Three pictures of a tag's items beside its name, in slanted panels (§6 "A tag's prints"): the
 * viewer's own picks more often than not, and always something else among them. The day's, until
 * somebody asks for others. A keyword on people has three of them instead, each named and leading
 * to their page.
 *
 * **Frames are read one at a time.** A still or a cover is a file already; a clip's opening and a
 * face are frames of the original, each an ffmpeg seek on a NAS that allows two at once for
 * everybody. So a print waits its turn, the middle one first, and leaving the page stops the rest.
 * Meanwhile each shows its sprite tile, softened, so none is blank. One that cannot be read shows
 * its item's cover.
 */

/** How long to wait before asking again for a frame that was refused: the ceiling's own advice. */
const RETRY_MS = 2_500;

const WHY: Record<TagPrint["why"], string | null> = {
    still: "Your still",
    clip: "Your clip",
    loved: "One you love",
    other: null,
};

const Print: React.FC<{
    print: TagPrint;
    /** Whether its frame may be read now, or has been. */
    mayRead: boolean;
    onRead: () => void;
}> = ({ print, mayRead, onRead }) => {
    const [attempt, setAttempt] = useState(0);
    const [refused, setRefused] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const reads = print.frame !== "ready" && print.atMs !== null && print.mediaId !== null;
    const failed = attempt > 1;
    const moments = useQuery({
        ...faceMomentsQuery(print.mediaId ?? "", print.atMs ?? 0),
        enabled: mayRead && reads && print.frame === "tile",
    });
    const found = print.frame !== "tile" || moments.isSuccess || moments.isError;
    const atMs = print.atMs === null ? null : Math.round(matchedMoment(moments.data, print.atMs));
    // The picture's box, not the slanted panel over it: measured, because the panels share a width.
    const { ref, width, height } = useElementSize<HTMLSpanElement>();

    // A refused frame is asked for once more after a wait. An effect, so leaving cancels it.
    useEffect(() => {
        if (!refused) return;

        const timer = setTimeout(() => {
            setRefused(false);
            setAttempt((count) => count + 1);
        }, RETRY_MS);

        return () => clearTimeout(timer);
    }, [refused]);

    let src: string | null = print.url;

    if (reads && print.mediaId !== null && !failed) {
        src =
            mayRead && found && !refused
                ? `/api/media/${encodeURIComponent(print.mediaId)}/still?at=${atMs}${
                      attempt > 0 ? `&try=${attempt}` : ""
                  }`
                : null;
    }

    const why = WHY[print.why];
    const objectPosition =
        print.focus && !failed && height > 0
            ? printPosition(print, print.focus, width / height)
            : undefined;
    const label = print.person?.name ?? print.title;

    return (
        <Link
            href={
                print.person
                    ? `/tags/${encodeURIComponent(print.person.tagId)}`
                    : `/media/${print.mediaId}${atMs === null ? "" : `?at=${atMs}`}`
            }
            prefetch={false}
            onClick={print.person ? undefined : rememberReturn}
            className={classes.print}
            title={why && !print.person ? `${why}: ${label}` : label}
            aria-label={label}
            style={{ flexGrow: printAspect(print) }}
        >
            <span ref={ref} className={classes.upright}>
                {/* The same moment, small, until its own frame has been read. */}
                {print.previewUrl && !failed && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={print.previewUrl}
                        className={classes.preview}
                        alt=""
                        draggable={false}
                        style={{ objectPosition }}
                    />
                )}
                {src && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        key={src}
                        src={src}
                        // The still as it was taken, where the screen is dense enough to show it.
                        srcSet={
                            print.fullUrl && print.width && print.width > 640
                                ? `${src} 640w, ${print.fullUrl} ${print.width}w`
                                : undefined
                        }
                        sizes="(max-width: 48em) 100vw, 45vw"
                        alt=""
                        draggable={false}
                        data-loaded={loaded || undefined}
                        style={{ objectPosition }}
                        onLoad={() => {
                            setLoaded(true);
                            onRead();
                        }}
                        onError={() => {
                            if (!reads || failed) onRead();
                            else if (attempt === 0) setRefused(true);
                            else setAttempt(2);
                        }}
                    />
                )}
            </span>
            {print.person && <span className={classes.name}>{print.person.name}</span>}
        </Link>
    );
};

const Prints: React.FC<{ prints: TagPrint[] }> = ({ prints }) => {
    const [read, setRead] = useState<ReadonlySet<string>>(new Set());
    const middle = prints[prints.length === 1 ? 0 : 1];
    const waiting = [middle, ...prints.filter((print) => print !== middle)].filter(
        (print) => print.frame !== "ready"
    );
    const next = waiting.find((print) => !read.has(print.key))?.key;

    return prints.map((print) => (
        <Print
            key={print.key}
            print={print}
            mayRead={print.key === next || read.has(print.key)}
            onRead={() =>
                setRead((keys) => (keys.has(print.key) ? keys : new Set(keys).add(print.key)))
            }
        />
    ));
};

export const TagPrints: React.FC<{ tagId: string }> = ({ tagId }) => {
    const { seed, reshuffle } = useTagSeed("prints");
    const { data, isError } = useTagPrints(tagId, seed);

    // Nothing to print, or no way to ask: the name has the band to itself.
    if (isError || data?.prints.length === 0) return null;

    return (
        <Box
            className={classes.prints}
            data-named={data?.prints.some((print) => print.person) || undefined}
            aria-busy={!data || undefined}
        >
            {data && (
                <>
                    <Box className={classes.frame}>
                        <Box className={classes.panels}>
                            <Prints key={`${tagId}:${seed}`} prints={data.prints} />
                        </Box>
                    </Box>
                    <ActionIcon
                        variant="default"
                        size={44}
                        radius="xl"
                        className={classes.reshuffle}
                        aria-label="Reshuffle the pictures"
                        title="Reshuffle the pictures"
                        onClick={reshuffle}
                    >
                        <DieGlyph size={18} />
                    </ActionIcon>
                </>
            )}
        </Box>
    );
};
