"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, Box, Button, Group, Paper, Stack, Switch, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";

import { locateInReel, type ReelEntry } from "@private-stock/core";

import { captionNames } from "@/components/stage/StageCaption";
import { TranscodeNotice } from "@/components/TranscodeNotice";
import { VideoPlayer } from "@/components/VideoPlayer";
import { ClipThumb } from "@/components/media/ClipThumb";
import { mediaDetailQuery } from "@/lib/api/media";
import { isTypingTarget } from "@/lib/typingTarget";

/**
 * Playing a run of spans through: a reel (§14d), and the clip page's run of the Clips tab (§14e
 * "Playing the small kinds").
 *
 * The seam is §8b's, unchanged: two `<video>` elements, one showing and one warming, and moving on
 * changes which is on screen. What a reel adds is that a span has a **position inside a file**, so
 * four things follow.
 *
 *  - **The warmed element is seeked to its in point.** `preload="auto"` buffers from zero, so
 *    warming a file for a span that begins at 01:40 would buffer its opening titles and the join
 *    would stall exactly as if nothing had been warmed.
 *  - **Two spans of one file cost one element.** Slots are keyed by media id, so a reel of A, B, A
 *    finds A still open when it comes back: nothing is rebuilt, the buffer survives, and the join
 *    is a seek.
 *  - **The bar measures the reel**, not whichever file the current span came from, and dragging it
 *    moves about the reel rather than about that file.
 *  - **Nothing is recorded.** Watching twelve seconds of a film inside somebody's highlight reel is
 *    not a statement about that film.
 *
 * **Every span is tried**, as the item page tries every file (§8): a verdict of "needs a rendition"
 * is measured on other devices, and Chrome plays most of the HEVC and MKV it is given. One this
 * browser refuses is remembered for the visit. A reel running on skips it; a page stopping at
 * each span stays on it and says why, as the item page does, rather than playing a different
 * clip in its place (2026-12-18).
 */

const formatRun = (ms: number): string => {
    const total = Math.round(ms / 1000);
    const minutes = Math.floor(total / 60);

    return `${minutes}:${String(total % 60).padStart(2, "0")}`;
};

/**
 * Where playback is, and which arrival it is.
 *
 * `atMs` is a position **in the source file**, set only when a seek lands part way into a span;
 * null means "from its in point". `nonce` is what makes asking twice work: jumping to the span you
 * are already on, or seeking inside it, changes neither the index nor the timecodes, so without a
 * counter the player would see the same arrival and do nothing.
 */
interface Cue {
    index: number;
    atMs: number | null;
    nonce: number;
}

interface ReelPlayerProps {
    entries: ReelEntry[];
    /** The entry to start on, by `ReelEntry.id`; the first when absent. */
    startId?: string;
    /** Told when the entry on screen changes, so a page can follow it -- its address, its panel. */
    onCurrent?: (entry: ReelEntry) => void;
    /**
     * Whether the end of one span starts the next. On for a reel, which is a cut meant to run;
     * the clip page follows the viewer's "play the next automatically" (§14b). Off, a span stops
     * at its out point and Next, n or the strip moves on.
     */
    rollOn?: boolean;
    /** The page's own switches, beside Loop. */
    controls?: React.ReactNode;
    /** Kept at the playhead, in the source file's milliseconds (`VideoPlayer`'s). */
    positionRef?: { current: number };
    /**
     * What the bar measures. `"run"`, a reel's: every span end to end, and dragging moves about
     * the reel. `"clip"`, the clip page's: the span on screen alone, and dragging moves within it
     * -- a page about one clip whose bar jumped to other clips read as stuck (2026-12-18). Loop,
     * which is about the run, is not offered with `"clip"`; Repeat is.
     */
    measure?: "run" | "clip";
    /** Round again from the in point at the out point. Wins over `rollOn`. */
    repeat?: boolean;
    /** Start playing on arrival: the viewer's "Play videos on open" on the clip page. */
    autoPlay?: boolean;
    /**
     * The page's own controls for the span on screen, handed through to the player's full
     * screen (`VideoPlayer`): the heart and the stars, the "more" menu's actions, the way back,
     * and a capture of the frame.
     */
    judge?: React.ReactNode;
    menuItems?: React.ReactNode;
    onClose?: () => void;
    onCapture?: (atMs: number) => void;
    capturing?: boolean;
    captureFailed?: boolean;
    /** False while something open over the player has the keys. */
    hotkeys?: boolean;
}

export const ReelPlayer: React.FC<ReelPlayerProps> = ({
    entries,
    startId,
    onCurrent,
    rollOn = true,
    controls,
    positionRef,
    measure = "run",
    repeat = false,
    autoPlay = true,
    judge,
    menuItems,
    onClose,
    onCapture,
    capturing,
    captureFailed,
    hotkeys,
}) => {
    const [cue, setCue] = useState<Cue>(() => ({
        index: Math.max(
            0,
            entries.findIndex((entry) => entry.id === startId)
        ),
        atMs: null,
        nonce: 0,
    }));
    /** Items this browser refused this visit, by media id: the file is what failed. */
    const [refused, setRefused] = useState<ReadonlySet<string>>(() => new Set());
    const [ended, setEnded] = useState(false);
    const [loop, setLoop] = useState(false);
    const freezeRef = useRef<(() => void) | null>(null);

    /** Every span, in order: what failed here is skipped or explained at the time, not before. */
    const playable = entries;
    const skipped = useMemo(
        () => entries.filter((entry) => refused.has(entry.media.id)).length,
        [entries, refused]
    );

    // A reel that shrinks under the cue — an entry removed while it was playing — must not be left
    // pointing past its own end.
    useEffect(() => {
        if (cue.index >= playable.length) {
            setCue({ index: 0, atMs: null, nonce: 0 });
            setEnded(false);
        }
    }, [cue.index, playable.length]);

    const current = playable[cue.index];
    const following = playable[cue.index + 1] ?? (loop ? playable[0] : undefined);
    /** Warmed only when it is expected to play: warming a file that will be refused is a read. */
    const next =
        following && following.media.directPlay && !refused.has(following.media.id)
            ? following
            : undefined;
    const currentRefused = current !== undefined && refused.has(current.media.id);
    const previousIndex = cue.index > 0 ? cue.index - 1 : loop ? playable.length - 1 : null;
    const nextIndex =
        cue.index + 1 < playable.length ? cue.index + 1 : loop && playable.length > 1 ? 0 : null;

    const currentId = current?.id;

    /**
     * Who is in the span on screen, for the caption over a full screen (`StageCaption`): the
     * clip's own name, and the people and tags of the item it was cut from. The item's details
     * rather than the clip's tags, which a reel never carries (`clipSchema.tags`), and the same
     * cache entry the item page reads, so a clip of something just watched costs nothing.
     */
    const source = useQuery({
        ...mediaDetailQuery(current?.media.id ?? ""),
        enabled: current !== undefined,
    });

    useEffect(() => {
        if (current) onCurrent?.(current);
        // Told once per arrival: a refetch handing over an equal entry is not a new one.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentId]);

    /** Run time before the current span, and of the whole thing: what the bar is measured against. */
    const offsetMs = playable.slice(0, cue.index).reduce((sum, entry) => sum + entry.clip.runMs, 0);
    const playableMs = playable.reduce((sum, entry) => sum + entry.clip.runMs, 0);

    /**
     * Move to a span, holding the picture until the new one can be seen.
     *
     * The freeze happens **before** the cue changes, while the outgoing element still exists and
     * still has a frame: a moment later the slot it lives in may have been emptied. Every way of
     * moving about a reel comes through here — the automatic advance, the strip, a seek, replay —
     * so this is the only place that needs to remember.
     */
    const goTo = (index: number, atMs: number | null = null) => {
        freezeRef.current?.();
        setEnded(false);
        setCue((previous) => ({ index, atMs, nonce: previous.nonce + 1 }));
    };

    /** n and p, as in the item viewer (§14b): the next span and the one before. */
    const stepRef = useRef<{ previous: number | null; next: number | null }>({
        previous: null,
        next: null,
    });

    stepRef.current = { previous: previousIndex, next: nextIndex };

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) {
                return;
            }

            const target =
                event.key === "n"
                    ? stepRef.current.next
                    : event.key === "p"
                      ? stepRef.current.previous
                      : undefined;

            if (target === undefined) return;

            event.preventDefault();
            if (target !== null && !event.repeat) goTo(target);
        };

        document.addEventListener("keydown", onKeyDown);

        return () => document.removeEventListener("keydown", onKeyDown);
    }, []);

    /**
     * Land on whatever span covers a position in reel time.
     *
     * The arithmetic is `locateInReel`, in core beside `spanRunMs`, because it is the same
     * conversion read the other way round and getting it wrong is invisible — a seek that lands
     * a second out still plays something.
     */
    const seekReel = (reelMs: number) => {
        const found = locateInReel(
            playable.map((entry) => entry.clip),
            reelMs
        );

        if (found) {
            goTo(found.index, found.atMs);
        }
    };

    /** Within the span on screen: the same arithmetic, over a run of one. */
    const seekClip = (clipMs: number) => {
        if (!current) return;

        const found = locateInReel([current.clip], clipMs);

        if (found) {
            goTo(cue.index, found.atMs);
        }
    };

    /**
     * Arriving on a span whose file was refused: a run moves on, as at its out point, unless
     * every file has been refused -- then it would only go round. Not with Repeat, which would
     * be the same span again.
     */
    const advanceRef = useRef<() => void>(() => undefined);

    useEffect(() => {
        if (currentRefused && rollOn && !repeat && skipped < playable.length) {
            advanceRef.current();
        }
    }, [currentRefused, cue.nonce, rollOn, repeat, skipped, playable.length]);

    if (!current) {
        return (
            <Alert color="gray" variant="light">
                There are no clips here yet.
            </Alert>
        );
    }

    /**
     * The end of a span.
     *
     * On the last one, with loop off, the reel is **over** rather than merely paused. Saying so is
     * what lets the transport offer to play it again: without it the element sat on the out point
     * and pressing play resumed the underlying file straight past it, into the rest of whatever
     * the last clip was cut from.
     */
    const advance = () => {
        if (repeat) {
            goTo(cue.index);
        } else if (!rollOn) {
            setEnded(true);
        } else if (cue.index + 1 < playable.length) {
            goTo(cue.index + 1);
        } else if (loop) {
            goTo(0);
        } else {
            setEnded(true);
        }
    };

    advanceRef.current = advance;

    /**
     * This browser refused the span's file. Running on, the reel moves past it; stopping at each
     * span, the page stays on it and says why (the notice above the picture).
     */
    const refuse = () => {
        if (!current) return;

        const mediaId = current.media.id;

        setRefused((previous) => new Set(previous).add(mediaId));
    };

    const detail = source.data?.id === current.media.id ? source.data : null;

    return (
        <Stack gap="sm">
            {currentRefused && detail && (
                <TranscodeNotice
                    mediaId={detail.id}
                    source={detail.playbackSource}
                    blockers={detail.playbackBlockers}
                />
            )}

            <VideoPlayer
                warmSource="reel"
                mediaId={current.media.id}
                durationMs={current.media.durationMs}
                /* The film's frames, on a bar that is the span alone; a run crosses files. */
                spriteVttUrl={measure === "clip" ? (detail?.spriteVttUrl ?? null) : null}
                spanFrames={measure === "clip"}
                poster={current.media.coverUrl}
                autoPlay={autoPlay}
                onUnplayable={refuse}
                steps={{
                    previous: previousIndex === null ? null : () => goTo(previousIndex),
                    next: nextIndex === null ? null : () => goTo(nextIndex),
                }}
                judge={judge}
                menuItems={menuItems}
                onClose={onClose}
                onCapture={onCapture}
                capturing={capturing}
                captureFailed={captureFailed}
                hotkeys={hotkeys}
                span={{
                    startMs: current.clip.startMs,
                    endMs: current.clip.endMs,
                    speed: current.clip.speed,
                    startAtMs: cue.atMs ?? undefined,
                    // The entry *and* the nonce: a reel may hold one span twice in a row, and
                    // seeking inside the span you are on is an arrival at the same entry.
                    token: `${current.id}:${cue.nonce}`,
                }}
                onSpanEnded={advance}
                /* One ahead, never two — §8b's bound, and the in point is what makes it useful. */
                preloadMediaId={next?.media.id ?? null}
                preloadStartMs={next?.clip.startMs ?? null}
                /* See the note above: a reel writes no history. */
                reportProgress={false}
                positionRef={positionRef}
                timeline={
                    measure === "clip"
                        ? { offsetMs: 0, totalMs: current.clip.runMs, onSeek: seekClip }
                        : { offsetMs, totalMs: playableMs, onSeek: seekReel }
                }
                atEnd={ended}
                // A run that stops at each span replays that span; one that rolls on has stopped
                // only at its end, and starts again.
                onReplay={() => goTo(rollOn ? 0 : cue.index)}
                freezeRef={freezeRef}
                caption={{
                    title: current.clip.label ?? current.media.title,
                    // Only once the details are this span's: a join keeps the last item's
                    // until its own arrive, and naming the wrong people is worse than none.
                    ...captionNames(detail ? detail.tags : null),
                }}
            />

            <Group justify="space-between" wrap="wrap" gap="xs">
                <Group gap="sm">
                    <Text size="sm" c="dimmed">
                        {ended && nextIndex === null
                            ? `Finished · ${playable.length} clip${playable.length === 1 ? "" : "s"} · ${formatRun(playableMs)}`
                            : `${cue.index + 1} of ${playable.length} · ${formatRun(playableMs)}`}
                        {skipped > 0 && ` · ${skipped} could not be played here`}
                    </Text>

                    {/* Also on the transport, where the play button is; here as well because this
                        is where the eye is when a reel stops. */}
                    {ended && nextIndex === null && (
                        <Button size="compact-xs" variant="default" onClick={() => goTo(0)}>
                            Play again
                        </Button>
                    )}
                </Group>

                <Group gap="sm">
                    <Button
                        size="compact-sm"
                        variant="default"
                        disabled={previousIndex === null}
                        onClick={() => previousIndex !== null && goTo(previousIndex)}
                        title="Previous (p)"
                    >
                        ‹ Previous
                    </Button>
                    <Button
                        size="compact-sm"
                        variant="default"
                        disabled={nextIndex === null}
                        onClick={() => nextIndex !== null && goTo(nextIndex)}
                        title="Next (n)"
                    >
                        Next ›
                    </Button>
                    {controls}
                    {/*
                     * Loop rather than shuffle. A reel's order is the cut, so a permutation of it is a
                     * different artefact; what people want from a highlight reel is for it to run
                     * again. Device-local, writing nothing.
                     */}
                    {measure === "run" && (
                        <Switch
                            size="xs"
                            label="Loop"
                            checked={loop}
                            onChange={(event) => setLoop(event.currentTarget.checked)}
                        />
                    )}
                </Group>
            </Group>

            {/*
             * The span strip: what is coming, and the way to jump into it.
             *
             * A reel's answer to §14b's up-next strip, and the **one place another person's spans
             * appear** — they all belong to the person named on the reel, so no row carries an
             * author of its own.
             */}
            <Box style={{ overflowX: "auto" }}>
                <Group gap="xs" wrap="nowrap" pb={4}>
                    {playable.map((entry, position) => (
                        <Paper
                            key={entry.id}
                            withBorder
                            p={4}
                            radius="sm"
                            onClick={() => goTo(position)}
                            style={{
                                cursor: "pointer",
                                flex: "0 0 auto",
                                borderColor:
                                    position === cue.index && !ended
                                        ? "var(--mantine-color-brass-5)"
                                        : undefined,
                            }}
                        >
                            <Stack gap={2} w={120}>
                                <ClipThumb
                                    clip={entry.clip}
                                    width={112}
                                    fallbackUrl={entry.media.coverUrl}
                                />
                                <Text size="xs" lineClamp={1}>
                                    {entry.clip.label ?? entry.media.title}
                                </Text>
                                <Group gap={4} wrap="nowrap">
                                    <Text size="xs" c="dimmed">
                                        {formatRun(entry.clip.runMs)}
                                    </Text>
                                    {entry.clip.speed !== null && (
                                        <Badge size="xs" variant="light" color="brass">
                                            {entry.clip.speed}×
                                        </Badge>
                                    )}
                                </Group>
                            </Stack>
                        </Paper>
                    ))}
                </Group>
            </Box>
        </Stack>
    );
};
