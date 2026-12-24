"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Anchor, Box, Button, Group, Menu, Stack, Text } from "@mantine/core";
import { useDisclosure, useMediaQuery } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";

import type { LibraryClipRun, ReelEntry } from "@private-stock/core";

import { LoadFailed } from "@/components/LoadFailed";
import { RatingControl } from "@/components/RatingControl";
import { ClipEditor } from "@/components/media/ClipEditor";
import { OpenGlyph, PencilGlyph, TrashGlyph } from "@/components/media/Glyph";
import { PlaybackMenu } from "@/components/media/PlaybackMenu";
import { ViewerKeysHelp } from "@/components/media/ViewerKeysHelp";
import { CLIP_TAG_FIELDS, ClipTagFields } from "@/components/media/ClipTagFields";
import { AddToReel } from "@/components/reel/AddToReel";
import { ReelPlayer } from "@/components/reel/ReelPlayer";
import { HeaderPlace } from "@/components/shell/HeaderPlace";
import { PageLoader } from "@/components/shell/PageLoader";
import { isGrand } from "@/components/media/StageFlash";
import { StageTitle } from "@/components/stage/StageTitle";
import { useStageFlash } from "@/lib/stage/useStageFlash";
import { leavesPage, useStageKeys } from "@/lib/stage/useStageKeys";
import { useStageOpinion } from "@/lib/stage/useStageOpinion";
import { api } from "@/lib/api/client";
import { useCaptureFrame } from "@/lib/api/frames";
import { useLibraryClipRun } from "@/lib/api/libraryTabs";
import { queryKeys } from "@/lib/api/queryKeys";
import { useMarkClips } from "@/lib/api/reels";
import { ratingFromNumpad } from "@/lib/api/userMedia";
import { parseView } from "@/lib/libraryQuery";
import { useAtEnd, usePlaybackPref, type AtEnd } from "@/lib/playbackPrefs";
import { readReturn, rememberReturn, returnLabel } from "@/lib/returnTo";
import { formatTimecode } from "@/lib/timecode";

/**
 * A clip, on a page of its own (§14e "Playing the small kinds").
 *
 * It was a modal over the grid, which is where its two faults came from: fullscreen fills the
 * window by laying the player over the page (`usePlayerFullscreen`), and inside a dialog that is
 * transformed and clipped it could only fill the dialog; and a dialog on a phone is a cramped
 * page that Back does not leave cleanly.
 *
 * **Not the item page.** `/media/:id` is a page about a file -- its progress, review, casting,
 * captures, the walk through a set by ids -- and nearly all of it would need a "but not for a
 * clip" (a span must not record watching it). This page is what a clip has: the reel player over
 * the run its address describes, starting here, and the clip's own marks and tags under it.
 *
 * **The run is frozen on arrival.** Rating a clip while sorted by rating, or tagging one out of
 * the filter, refetches the run; the order played is the one the page opened with, and only each
 * clip's own fields are taken from the fresh answer.
 */

const ClipPage: React.FC<{ params: Promise<{ id: string }> }> = ({ params }) => {
    const { id } = use(params);
    const search = useSearchParams();
    const [query] = useState(() => search.toString());
    const view = useMemo(() => {
        const parsed = parseView(new URLSearchParams(query));

        return { ...parsed, kind: "clip" as const, page: 0 };
    }, [query]);
    const fromTop = new URLSearchParams(query).get("run") === "1";

    // Read once, as the item page does: where this tab came from must not change under it.
    const [returnTo] = useState<string | null>(() =>
        typeof window === "undefined" ? null : readReturn()
    );
    const back = { href: returnTo ?? "/?view=grid&kind=clip" };

    const run = useLibraryClipRun(view, true);
    const inRun = run.data?.items.some((entry) => entry.id === id) ?? false;
    const alone = useQuery({
        queryKey: queryKeys.clips.play(id),
        queryFn: () => api<LibraryClipRun>(`/api/clips/${encodeURIComponent(id)}/play`),
        enabled: run.isSuccess && !inRun,
    });

    const [frozen, setFrozen] = useState<{ ids: string[]; alone: boolean; more: boolean } | null>(
        null
    );

    useEffect(() => {
        if (frozen) return;

        if (run.data && inRun) {
            setFrozen({
                ids: run.data.items.map((entry) => entry.id),
                alone: false,
                more: run.data.more,
            });
        } else if (alone.data) {
            setFrozen({ ids: alone.data.items.map((entry) => entry.id), alone: true, more: false });
        }
    }, [frozen, run.data, inRun, alone.data]);

    /** Every entry seen, by id, so one filtered out by an edit keeps its place in the run. */
    const known = useRef(new Map<string, ReelEntry>());

    for (const entry of [...(run.data?.items ?? []), ...(alone.data?.items ?? [])]) {
        known.current.set(entry.id, entry);
    }

    const entries = useMemo(
        () =>
            (frozen?.ids ?? []).flatMap((entryId) => {
                const entry = known.current.get(entryId);

                return entry ? [entry] : [];
            }),
        // `known` is refreshed by every answer; the answers are what change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [frozen, run.data, alone.data]
    );

    const [currentId, setCurrentId] = useState(id);
    const current = entries.find((entry) => entry.id === currentId) ?? entries[0];

    const [storedAtEnd, setStoredAtEnd] = useAtEnd();
    /**
     * Play from the top is asking for the run, whatever is stored for one clip opened -- until
     * the choice is made here. Derived rather than copied into state on mount, which is before
     * the stored preference has been read (`useAtEnd`).
     */
    const [atEndSet, setAtEndSet] = useState<AtEnd | null>(null);
    const atEnd = atEndSet ?? (fromTop ? "next" : storedAtEnd);
    const narrow = useMediaQuery("(max-width: 48em)") ?? false;
    /**
     * Held while a tag box has the keys: rolling on mid-word would remount the boxes for the
     * next clip, losing the half-typed name or filing it under a clip you were no longer
     * looking at.
     */
    const [typing, setTyping] = useState(false);

    /**
     * The address follows the clip on screen, so a reload or a shared link lands on it. Replaced
     * rather than pushed: Back leaves the page, as it leaves the item viewer (§14b).
     */
    const follow = (entry: ReelEntry) => {
        setCurrentId(entry.id);
        window.history.replaceState(
            window.history.state,
            "",
            `/clips/${encodeURIComponent(entry.id)}?${query}`
        );
    };

    const marks = useMarkClips();
    const [autoplayOnOpen] = usePlaybackPref("autoplayOnOpen");
    const capture = useCaptureFrame(current?.clip.mediaId ?? "");
    const [editing, setEditing] = useState(false);
    const [helpOpen, help] = useDisclosure(false);

    /** Off the run, and on to whatever took its place; out of the page with nothing left. */
    const discard = (clipId: string) => {
        const ids = frozen?.ids.filter((entryId) => known.current.get(entryId)?.clip.id !== clipId);

        if (!frozen || !ids || ids.length === 0) {
            router.push(back.href);

            return;
        }

        setFrozen({ ...frozen, ids });
    };

    /**
     * Into the whole video, at the moment on screen (§14e "Playing the small kinds"): the
     * playhead while it is inside this clip, its in point otherwise -- before the first frame,
     * or still on the last clip's file at a join.
     */
    const router = useRouter();
    const positionRef = useRef(0);
    const openWhole = useRef<() => void>(() => undefined);

    openWhole.current = () => {
        if (!current) return;

        const { mediaId, startMs, endMs } = current.clip;
        const at = positionRef.current;
        const atMs = at > startMs && at < endMs ? Math.round(at) : startMs;

        rememberReturn();
        router.push(`/media/${encodeURIComponent(mediaId)}?at=${atMs}`);
    };

    /** The word over the picture that something was done, as on the item page (`StageFrame`). */
    const flashControl = useStageFlash(current?.clip.id ?? null);
    const { flash } = flashControl;
    const setOpinion = useStageOpinion(
        {
            mutate: (patch, outcome) => {
                if (current) marks.mutate({ clipIds: [current.clip.id], ...patch }, outcome);
            },
        },
        flashControl
    );

    /**
     * The viewer's keys, as they mean on the item page (§14 "Hotkeys"), for the clip: w, t and
     * Shift+T into its tag boxes and e into the tag box; the numpad rates and h hearts it;
     * Delete opens its editor, whose Discard is the confirmation; ? the map; Escape back to the
     * set; Enter, as in the tasting and the showcase, the whole video. The player has the rest.
     */
    const clipKeys = current?.clip;
    const focusField = (field: string): boolean => {
        // Into the boxes under the player, which a full screen covers.
        if (!clipKeys?.mine || document.fullscreenElement) return false;

        document.querySelector<HTMLElement>(`[data-clip-field="${field}"]`)?.focus();

        return true;
    };

    useStageKeys(
        "clip",
        {
            help: help.open,
            open: () => openWhole.current(),
            close: leavesPage(() => router.push(back.href)),
            anyTag: () => focusField("tag"),
            ...(clipKeys?.mine && {
                rate: (press: string) =>
                    setOpinion({ rating: ratingFromNumpad(Number(press.slice(-1))) }),
                favourite: () => setOpinion({ favorite: !clipKeys.favorite }),
            }),
            ...(clipKeys?.editable && { trash: () => setEditing(true) }),
        },
        clipKeys !== undefined && !editing && !helpOpen,
        (field) => CLIP_TAG_FIELDS.includes(field) && focusField(field)
    );

    const position = frozen && current ? frozen.ids.indexOf(current.id) + 1 : 0;
    /** The way back and the way it plays, in the header as the item page's are (§14b). */
    const headerPlace = (
        <HeaderPlace
            back={{
                href: back.href,
                label: returnTo ? returnLabel(returnTo) : "Clips",
                returning: returnTo !== null,
            }}
            position={
                frozen && !frozen.alone && position > 0
                    ? `${position.toLocaleString()} of ${frozen.more ? "the first " : ""}${frozen.ids.length.toLocaleString()}`
                    : null
            }
        >
            <PlaybackMenu
                narrow={narrow}
                atEnd={{
                    value: atEnd,
                    onChange: (value) => {
                        setAtEndSet(value);
                        setStoredAtEnd(value);
                    },
                    description:
                        atEnd === "next"
                            ? "The next clip plays when this one ends"
                            : atEnd === "repeat"
                              ? "A clip starts again from its in point"
                              : "Playing stops at the clip's out point",
                }}
            />
        </HeaderPlace>
    );

    const failed = run.isError ? run.error : alone.isError ? alone.error : null;

    if (failed) {
        return (
            <Stack gap="lg">
                {headerPlace}
                <LoadFailed
                    error={failed}
                    what="this clip"
                    onRetry={() => {
                        void run.refetch();
                        void alone.refetch();
                    }}
                />
            </Stack>
        );
    }

    if (!frozen || !current) {
        return (
            <Stack gap="lg">
                {headerPlace}
                <PageLoader />
            </Stack>
        );
    }

    const clip = current.clip;
    const celebration = flash && isGrand(flash) ? flash : null;

    /** The stars and the heart in a full screen's bar, where the row under the player is gone. */
    const judge = clip.mine ? (
        <RatingControl
            rating={clip.rating}
            favorite={clip.favorite}
            onChange={setOpinion}
            celebration={celebration}
            large
        />
    ) : undefined;

    /** The bar's "more" menu: editing the clip, from a full screen without a keyboard. */
    const menuItems = clip.editable ? (
        <>
            <Menu.Label>This clip</Menu.Label>
            <Menu.Item leftSection={<PencilGlyph size={16} />} onClick={() => setEditing(true)}>
                Edit…
            </Menu.Item>
            <Menu.Item
                color="oxblood"
                leftSection={<TrashGlyph size={16} />}
                onClick={() => setEditing(true)}
            >
                Discard…
            </Menu.Item>
        </>
    ) : undefined;

    return (
        <Stack gap="md">
            {headerPlace}

            <ReelPlayer
                entries={entries}
                startId={id}
                autoPlay={fromTop || autoplayOnOpen}
                judge={judge}
                menuItems={menuItems}
                onClose={() => {
                    if (document.fullscreenElement) {
                        void document.exitFullscreen().catch(() => undefined);
                    }
                    router.push(back.href);
                }}
                onCapture={(atMs) => capture.mutate(atMs)}
                capturing={capture.isPending}
                captureFailed={capture.isError}
                hotkeys={!editing && !helpOpen}
                onCurrent={follow}
                rollOn={atEnd === "next" && !typing}
                repeat={atEnd === "repeat"}
                measure="clip"
                flash={flash}
                heading={
                    <Stack gap={4}>
                        <StageTitle title={clip.label ?? clip.mediaTitle}>
                            <Group gap={narrow ? "xs" : "md"} w={narrow ? "100%" : undefined}>
                                {/* Your judgement of the span (§14d "Clips in the library"), with
                                    the item page's glasses and heart -- and its keys. */}
                                {clip.mine && (
                                    <Box w={narrow ? "100%" : undefined}>
                                        <RatingControl
                                            rating={clip.rating}
                                            favorite={clip.favorite}
                                            onChange={setOpinion}
                                            celebration={celebration}
                                            large={narrow}
                                        />
                                    </Box>
                                )}
                                {/* What a clip is for, on its own page (§14e "A clip's tile"). */}
                                <AddToReel clip={clip} label="+ Reel" />
                                {clip.editable && (
                                    <Button
                                        variant="default"
                                        onClick={() => setEditing(true)}
                                        title="Name, speed, tags, or discard (Delete)"
                                    >
                                        Edit
                                    </Button>
                                )}
                                {/* The bar above measures only this clip. */}
                                <Button
                                    variant="light"
                                    color="brass"
                                    leftSection={<OpenGlyph size={14} />}
                                    onClick={() => openWhole.current()}
                                    title="Open the whole video at this moment (Enter)"
                                >
                                    Whole video
                                </Button>
                            </Group>
                        </StageTitle>
                        <Text
                            size="sm"
                            c="dimmed"
                            style={{ minWidth: 0, overflowWrap: "anywhere" }}
                        >
                            {formatTimecode(clip.startMs)}–{formatTimecode(clip.endMs)} of{" "}
                            <Anchor
                                component={Link}
                                href={`/media/${encodeURIComponent(clip.mediaId)}?at=${clip.startMs}`}
                                onClick={() => rememberReturn()}
                                inherit
                            >
                                {clip.mediaTitle}
                            </Anchor>
                        </Text>
                    </Stack>
                }
                positionRef={positionRef}
            />

            {/* Keyed by clip, so a half-typed name does not carry over to the next one. */}
            {clip.mine && (
                <Box onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}>
                    <ClipTagFields key={clip.id} clip={clip} />
                </Box>
            )}

            {editing && (
                <ClipEditor
                    clip={clip}
                    onClose={() => setEditing(false)}
                    onDiscarded={() => discard(clip.id)}
                />
            )}
            <ViewerKeysHelp opened={helpOpen} onClose={help.close} />
        </Stack>
    );
};

export default ClipPage;
