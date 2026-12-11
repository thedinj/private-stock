"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Loader, Stack, Text } from "@mantine/core";

import { domainTailMs, type MediaListItem } from "@private-stock/core";

import { CastGlyph, PlayGlyph } from "@/components/media/Glyph";
import { isGrand, StageFlash } from "@/components/media/StageFlash";
import { ViewerKeysHelp } from "@/components/media/ViewerKeysHelp";
import { StillSlots } from "@/components/media/StillSlots";
import type { QuickTagField } from "@/components/media/QuickTag";
import type { AnyTagChoice } from "@/components/tags/AnyTagInput";
import { VideoPlayer } from "@/components/VideoPlayer";
import {
    useTastingClipSeconds,
    usePlaybackPref,
    useSkipBackSeconds,
    useSkipForwardSeconds,
    useTastingPhotoSeconds,
} from "@/lib/playbackPrefs";
import { getActiveDomain } from "@/lib/activeDomain";
import {
    ratingAfterPressing,
    type UserMediaPatch,
    type UserMediaResult,
} from "@/lib/api/userMedia";
import type { TasteCut } from "@/lib/cast/CastProvider";
import { useAuth } from "@/lib/api/AuthProvider";
import { useItemWarming, useOpenItem } from "@/lib/openItem";
import { rememberReturnTo } from "@/lib/returnTo";
import { saveShowcasePosition } from "@/lib/showcase/restore";
import { type ShowcaseSet, showcaseSetKey } from "@/lib/showcase/set";
import { fasterRate, slowerRate } from "@/lib/playbackRate";
import { useStageKeys } from "@/lib/stage/useStageKeys";
import { useStageFlash } from "@/lib/stage/useStageFlash";
import { useStageOpinion } from "@/lib/stage/useStageOpinion";
import { useDoubleTap, useSwipe } from "@/lib/stage/useStageGestures";
import { useStageSuggestion } from "@/lib/stage/useStageSuggestion";
import { tasteCut } from "@/lib/tasting/castTastes";
import { recordTaste } from "@/lib/tasting/recordTaste";
import { readTastingPosition, saveTastingPosition } from "@/lib/tasting/restore";
import {
    pickAnotherSegment,
    pickRoomSegment,
    type Segment,
    seekBase,
    segmentAt,
    segmentFrom,
    segmentProgress,
} from "@/lib/tasting/segment";
import { passedOver, seek, type Cursor, type Position, type Seek } from "@/lib/tasting/sequence";
import { stageTargets } from "@/lib/tasting/targets";
import { useDismissableIdleControls } from "@/lib/useIdleControls";
import { usePlayerFullscreen } from "@/lib/usePlayerFullscreen";
import { useStillDwell } from "@/lib/useStillDwell";
import { usePictureTap } from "@/lib/useWakingTap";
import { mayWarmNextItem } from "@/lib/videoWarming";

import { TastingControls } from "./TastingControls";
import { TastingTrash } from "./TastingTrash";
import { TastingTag } from "./TastingTag";
import { useTastingCast } from "./useTastingCast";
import { useTastingPages } from "./useTastingPages";

import classes from "./Tasting.module.scss";

/**
 * The tasting (§14g): the filtered library or a playlist, one item at a time, a few seconds of
 * each.
 *
 * A film plays a random segment of the clip length; a photograph is held for the photo length;
 * then the next, round and round. The set and its order are the grid's, read from the same
 * address the showcase reads.
 *
 * **Two layers, one showing.** A film layer (a bare `VideoPlayer`) and a picture layer
 * (`StillSlots`), stacked, crossfading as the set turns from one kind to the other. Each also
 * gets the next item ready -- see `stageTargets` -- so a join is a change of which layer is
 * lit rather than a download.
 *
 * **Only what you press is written** (§14g "Judging while tasting"): a rating -- which marks the
 * item watched, as every rating does -- a heart, and, for an administrator, a performer said yes
 * to. No resume position and no watched mark of its own: a few seconds from the middle of
 * something is not watching it, exactly as a reel is not (§14d). What was judged here is passed
 * over on every lap after, so a set like "Unrated only" drains as it is worked through.
 *
 * One thing is written unpressed: a taste that plays to its end records the item as opened
 * (`recordTaste`, §14j) -- last viewed, never watched -- so "Never opened" drains as it is tasted.
 */

interface TastingStageProps {
    /** What is being tasted. Memoised by the caller: a new object is a new set. */
    set: ShowcaseSet;
    onExit: () => void;
    /** The same set as a wall. */
    onShowcase: () => void;
}

/** How long the layers take to cross, and how long the outgoing one is left alone meanwhile. */
const FADE_MS = 420;

/**
 * How long an item may sit without moving before it is given up on.
 *
 * A film whose playhead has not advanced, or a picture whose clock has not started, in this long
 * is a stalled file on a busy NAS or a decode that will never finish -- and a show running
 * unattended must not wait in front of it for ever. Long enough for a cold file with its index
 * at the end to arrive.
 */
const STALL_MS = 15_000;

const addTo = (set: ReadonlySet<string>, id: string): ReadonlySet<string> =>
    set.has(id) ? set : new Set([...set, id]);

interface Visit {
    segment: Segment | null;
    token: number;
    holdMs: number;
}

/** What the film layer holds: the item, its span, and whether it is the one on show. */
interface VideoLayer {
    item: MediaListItem;
    span: { startMs: number; endMs: number; speed: null; token: string };
    live: boolean;
    preload: { id: string; startMs: number } | null;
}

interface Reservation {
    segment: Segment;
    clipMs: number;
    token: number;
}

const streamUrl = (id: string): string => `/api/media/${id}/stream`;

const needed = (result: Seek | null): number | null =>
    result?.kind === "need" ? result.page : null;

export const TastingStage: React.FC<TastingStageProps> = ({ set, onExit, onShowcase }) => {
    const filter = showcaseSetKey(set);
    const open = useOpenItem();
    const { hasScope } = useAuth();

    // Outside the shell, so `PageTurn` is not here to warm the item the Open control names.
    useItemWarming();
    const stageRef = useRef<HTMLDivElement | null>(null);
    const {
        isFullscreen,
        toggle: toggleFullscreen,
        attachContainer,
    } = usePlayerFullscreen(stageRef);

    const { pages, ensure, release, errorPage, retry } = useTastingPages(set);
    const [clipSeconds, setClipSeconds] = useTastingClipSeconds();
    const [photoSeconds, setPhotoSeconds] = useTastingPhotoSeconds();
    const [muted, setMuted] = usePlaybackPref("muted");

    const [held, setHeld] = useState(false);
    const [refused, setRefused] = useState(false);
    const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
    /**
     * What has been judged here, and is passed over from now on -- see `passedOver`.
     *
     * The item on stage is judged into `judgedHere`, with the arrival it was judged on, and moves
     * into `judged` once that arrival is over: passed over at once, the stage would move off the
     * thing just rated. By arrival rather than by id, so a set of one, stepped round to itself,
     * still finds it judged.
     */
    const [judged, setJudged] = useState<ReadonlySet<string>>(() => new Set());
    const [judgedHere, setJudgedHere] = useState<{
        serial: string | null;
        ids: ReadonlySet<string>;
    }>(() => ({ serial: null, ids: new Set() }));
    const [menu, setMenu] = useState<"settings" | "speed" | null>(null);
    const [helpOpen, setHelpOpen] = useState(false);
    /** The item whose deletion is being asked about (§14j), or null; the taste holds meanwhile. */
    const [trashing, setTrashing] = useState<string | null>(null);
    /**
     * The tag box (§14 "Hotkeys", `QuickTag`): the item it is on and which box, closed when that
     * is null. The item is the one on stage when it opened, since a TV's queue moves on under it,
     * and is kept after it closes so that a failed write is still said.
     */
    const [tagging, setTagging] = useState<{
        item: MediaListItem;
        field: QuickTagField | null;
    } | null>(null);
    const tagOpen = tagging !== null && tagging.field !== null;
    const [mayCue, setMayCue] = useState(false);

    // Asked after mount: it reads `navigator.connection`, which the server does not have.
    useEffect(() => setMayCue(mayWarmNextItem()), []);

    /**
     * Where the show is looking from, and which arrival that is.
     *
     * Null until mount, because where to begin is read from session storage: from the start, or
     * from the item the viewer was last on when the tasting is being returned to.
     */
    const [cursor, setCursor] = useState<{ value: Cursor; nonce: number } | null>(null);

    useEffect(() => {
        const saved = readTastingPosition(filter);

        setCursor({
            value: saved
                ? { kind: "anchor", page: saved.page, itemId: saved.itemId }
                : { kind: "start" },
            nonce: 0,
        });
        setFailed(new Set());
        setJudged(new Set());
        setJudgedHere({ serial: null, ids: new Set() });
    }, [filter]);

    /**
     * The item on stage, derived rather than stored.
     *
     * Derived so that giving up on an item is nothing more than adding it to `failed`: the same
     * cursor then resolves to the next thing that can be tasted, with no second path for "skip".
     */
    const anchoredId = cursor?.value.kind === "anchor" ? cursor.value.itemId : null;
    const skip = useMemo(
        () => passedOver(failed, judged, anchoredId),
        [failed, judged, anchoredId]
    );
    const result = useMemo(
        () => (cursor ? seek(cursor.value, pages, skip) : null),
        [cursor, pages, skip]
    );
    const current = result?.kind === "found" ? result : null;

    const upcomingResult = useMemo(
        () =>
            current
                ? seek(
                      { kind: "step", from: current.position, direction: 1 },
                      pages,
                      passedOver(failed, new Set([...judged, ...judgedHere.ids]), null)
                  )
                : null,
        [current, pages, failed, judged, judgedHere]
    );
    const upcoming = upcomingResult?.kind === "found" ? upcomingResult.item : null;

    // Whatever either question is waiting on.
    const needCurrent = needed(result);
    const needUpcoming = needed(upcomingResult);

    useEffect(() => {
        if (needCurrent !== null) ensure(needCurrent);
        if (needUpcoming !== null) ensure(needUpcoming);
    }, [needCurrent, needUpcoming, ensure]);

    const currentPage = current?.position.page ?? null;

    useEffect(() => {
        if (currentPage !== null) release(currentPage);
    }, [currentPage, release]);

    /** Which arrival this is: every clock, latch and segment keys on it. */
    const serial = current && cursor ? `${cursor.nonce}:${current.item.id}` : null;
    const serialRef = useRef(serial);

    serialRef.current = serial;

    const currentId = current?.item.id ?? null;

    // The arrival something was judged on is over: from now on it is passed over.
    useEffect(() => {
        if (judgedHere.serial === serial || judgedHere.ids.size === 0) return;

        const leaving = judgedHere.ids;

        setJudged((previous) => new Set([...previous, ...leaving]));
        setJudgedHere({ serial, ids: new Set() });
    }, [serial, judgedHere]);

    /**
     * Segments, chosen once per arrival and kept.
     *
     * The next film's segment is **reserved** before it arrives, because the player warms it
     * from its in point (`preloadStartMs`): warming from a start the arrival then did not use
     * would buffer the wrong seconds. The arrival takes the reservation and it is gone, so the
     * next lap round the set gets a fresh random moment.
     *
     * Written during render, idempotently: an arrival or a reservation that exists is returned
     * as it is, so a second render -- React's development double-render among them -- cannot
     * roll the dice again.
     */
    const visits = useRef(new Map<string, Visit>());
    const reservations = useRef(new Map<string, Reservation>());
    const tokens = useRef(0);
    const clipMs = clipSeconds * 1_000;

    const momentOf = (mediaId: string): number | undefined => {
        for (const page of pages.values()) {
            const atMs = page.moments?.[mediaId];

            if (atMs !== undefined) return atMs;
        }

        return undefined;
    };

    const reserve = (item: MediaListItem): Reservation => {
        const existing = reservations.current.get(item.id);

        if (existing && existing.clipMs === clipMs) {
            return existing;
        }

        tokens.current += 1;

        // A look's set opens each item on its match; anything else, on a random moment.
        const matchedAt = momentOf(item.id);
        const fresh = {
            segment:
                matchedAt === undefined
                    ? pickRoomSegment(item.durationMs, clipMs, domainTailMs(getActiveDomain()))
                    : segmentAt(item.durationMs, clipMs, matchedAt),
            clipMs,
            token: tokens.current,
        };

        reservations.current.set(item.id, fresh);

        return fresh;
    };

    let visit: Visit | null = null;

    if (current && serial) {
        visit = visits.current.get(serial) ?? null;

        if (!visit) {
            const reservation = current.item.kind === "video" ? reserve(current.item) : null;

            tokens.current += 1;
            visit = {
                segment: reservation?.segment ?? null,
                token: reservation?.token ?? tokens.current,
                holdMs: photoSeconds * 1_000,
            };

            // One arrival at a time, and nothing reserved but what comes next.
            visits.current = new Map([[serial, visit]]);
            reservations.current = new Map();
        }
    }

    const upcomingReservation = upcoming?.kind === "video" ? reserve(upcoming) : null;

    // --- On a TV (§14g, "On a TV") ---

    /** A film's taste for the TV: its match in a look's set, a random moment otherwise. */
    const cutFor = (item: MediaListItem) => {
        const matchedAt = momentOf(item.id);

        return tasteCut(
            matchedAt === undefined
                ? pickRoomSegment(item.durationMs, clipMs, domainTailMs(getActiveDomain()))
                : segmentAt(item.durationMs, clipMs, matchedAt),
            clipMs
        );
    };

    /** Another moment of a film for the TV, clear of the one it was showing. */
    const anotherCutFor = (item: MediaListItem, previous: TasteCut | null) => {
        const tailMs = domainTailMs(getActiveDomain());

        return tasteCut(
            previous
                ? pickAnotherSegment(item.durationMs, clipMs, tailMs, {
                      startMs: previous.startMs,
                      endMs: previous.startMs + previous.lengthMs,
                  })
                : pickRoomSegment(item.durationMs, clipMs, tailMs),
            clipMs
        );
    };

    const followTv = useCallback((position: Position, itemId: string) => {
        setCursor((previous) => ({
            value: { kind: "anchor", page: position.page, itemId },
            nonce: (previous?.nonce ?? 0) + 1,
        }));
    }, []);

    const tv = useTastingCast({
        current,
        pages,
        // What has been judged is not queued again, on the TV as here; what is queued plays out.
        failed: passedOver(failed, new Set([...judged, ...judgedHere.ids]), null),
        ensure,
        clipMs,
        cutFor,
        anotherCutFor,
        follow: followTv,
    });
    const onTv = tv?.active ?? false;
    /**
     * Held here for the time being: by a hold, by something open over the stage, or while the
     * tasting is handed to a TV -- the picker and the first cut take seconds, and it played on
     * here through them.
     */
    const paused = held || helpOpen || trashing !== null || tagOpen || (tv?.starting ?? false);
    const wasOnTv = useRef(false);

    /**
     * A tasting that leaves the TV -- stopped here, from the TV's remote, or the TV gone -- carries
     * on here from the item the TV was on, held: a show starting with sound on its own is the
     * surprise a stop does not ask for.
     */
    useEffect(() => {
        if (wasOnTv.current && !onTv) setHeld(true);

        wasOnTv.current = onTv;
    }, [onTv]);

    /**
     * Stepping. A step is a new cursor, so it is a new arrival even at the same item -- a set
     * of one plays a fresh moment of itself each time round.
     *
     * Stepping lets go of a hold: somebody pressing Next wants to see the next thing, not a
     * paused frame of it.
     */
    const freezeRef = useRef<(() => void) | null>(null);

    const step = useCallback(
        (direction: 1 | -1) => {
            if (!current) return;

            // Back from the very first item before the end of the set is known has nowhere to go.
            if (
                direction === -1 &&
                seek({ kind: "step", from: current.position, direction: -1 }, pages, skip).kind ===
                    "none"
            ) {
                return;
            }

            // Hold the last frame across a film-to-film join, as a reel does (§14d).
            if (current.item.kind === "video") freezeRef.current?.();

            setHeld(false);
            setRefused(false);
            setCursor((previous) => ({
                value: { kind: "step", from: current.position, direction },
                nonce: (previous?.nonce ?? 0) + 1,
            }));
        },
        [current, pages, skip]
    );

    /** The thing on stage has had its time. Only the arrival that is still on stage may say so. */
    const finished = useCallback(
        (from: string | null) => {
            if (from !== null && from === serialRef.current) {
                // A serial is `nonce:id`; the taste that ran out is this item's (§14j).
                recordTaste(from.slice(from.indexOf(":") + 1));
                step(1);
            }
        },
        [step]
    );

    const giveUp = useCallback((id: string) => {
        setFailed((previous) => {
            if (previous.has(id)) return previous;

            const next = new Set(previous);

            next.add(id);

            return next;
        });
    }, []);

    // --- Photographs ---

    /** Which picture `StillSlots` last said it could paint. */
    const [paintedId, setPaintedId] = useState<string | null>(null);

    const photoOnStage = current?.item.kind === "image";
    const dwell = useStillDwell({
        arrivalKey: serial ?? "",
        dwellMs: photoOnStage && visit && !onTv ? visit.holdMs : null,
        held: paused,
        onEnded: () => finished(serial),
    });
    const { begin } = dwell;

    useEffect(() => {
        if (photoOnStage && current && paintedId === current.item.id) begin();
    }, [photoOnStage, current, paintedId, begin]);

    // --- Layers ---

    /**
     * Whether the non-showing layer may take up the next item yet.
     *
     * Not until the crossfade is over: the outgoing layer is still visible while it fades, and
     * swapping what it holds in that moment would flash the next item's first frame through
     * the dissolve. Until then it keeps what it had, held.
     */
    const [settledSerial, setSettledSerial] = useState<string | null>(null);

    useEffect(() => {
        if (serial === null) return;

        const timer = setTimeout(() => setSettledSerial(serial), FADE_MS);

        return () => clearTimeout(timer);
    }, [serial]);

    const cueReady = settledSerial === serial;
    const targets = current ? stageTargets(current.item, upcoming, mayCue) : null;

    const lastVideoLayer = useRef<VideoLayer | null>(null);
    const lastPhotoLayer = useRef<{ item: MediaListItem; live: boolean } | null>(null);

    let videoLayer: VideoLayer | null = null;

    if (targets?.video && targets.videoLive && visit?.segment) {
        videoLayer = {
            item: targets.video,
            span: { ...visit.segment, speed: null, token: `${targets.video.id}:${visit.token}` },
            live: true,
            preload:
                targets.videoPreload && upcomingReservation
                    ? {
                          id: targets.videoPreload.id,
                          startMs: upcomingReservation.segment.startMs,
                      }
                    : null,
        };
    } else if (cueReady) {
        videoLayer =
            targets?.video && upcomingReservation
                ? {
                      item: targets.video,
                      span: {
                          ...upcomingReservation.segment,
                          speed: null,
                          token: `${targets.video.id}:${upcomingReservation.token}`,
                      },
                      live: false,
                      preload: null,
                  }
                : null;
    } else if (lastVideoLayer.current) {
        videoLayer = { ...lastVideoLayer.current, live: false, preload: null };
    }

    lastVideoLayer.current = videoLayer;

    let photoLayer: { item: MediaListItem; live: boolean } | null = null;

    if (targets?.photo && targets.photoLive) {
        photoLayer = { item: targets.photo, live: true };
    } else if (cueReady) {
        photoLayer = targets?.photo ? { item: targets.photo, live: false } : null;
    } else if (lastPhotoLayer.current) {
        photoLayer = { ...lastPhotoLayer.current, live: false };
    }

    lastPhotoLayer.current = photoLayer;

    const photoPreload = targets?.photoLive ? targets.photoPreload : null;
    const videoLayerId = videoLayer?.item.id ?? null;

    // --- The playhead, the stall watchdog and the progress line ---

    const positionRef = useRef(0);
    const progressRef = useRef<HTMLDivElement | null>(null);
    const videoOnStage = current?.item.kind === "video";
    const segment = visit?.segment ?? null;

    /**
     * The line under a film, drawn from the playhead without React.
     *
     * One transform per frame, written straight to the element: re-rendering the stage sixty
     * times a second to move a line is the cost `positionRef` exists to avoid.
     */
    useEffect(() => {
        const line = progressRef.current;

        if (!videoOnStage || !segment || !line) return;

        let frame = 0;
        const draw = () => {
            line.style.transform = `scaleX(${segmentProgress(positionRef.current, segment)})`;
            frame = requestAnimationFrame(draw);
        };

        frame = requestAnimationFrame(draw);

        return () => cancelAnimationFrame(frame);
    }, [videoOnStage, segment, serial]);

    const dwellRunning = dwell.running;
    const dwellRunningRef = useRef(dwellRunning);

    dwellRunningRef.current = dwellRunning;

    /**
     * Giving up on an item that has stopped moving.
     *
     * Motion is a playhead that advanced, or a picture's clock that is running. A hold, a
     * refused start and a hidden tab are all somebody else's reason for stillness and reset the
     * count rather than adding to it.
     */
    useEffect(() => {
        if (!current || paused || onTv) return;

        const id = current.item.id;
        let lastPosition = positionRef.current;
        let lastMotion = Date.now();

        const timer = setInterval(() => {
            const now = Date.now();
            const moved =
                current.item.kind === "video"
                    ? positionRef.current !== lastPosition
                    : dwellRunningRef.current;

            lastPosition = positionRef.current;

            if (moved || document.hidden) {
                lastMotion = now;
            } else if (now - lastMotion > STALL_MS) {
                giveUp(id);
            }
        }, 1_000);

        return () => clearInterval(timer);
    }, [current, paused, onTv, giveUp]);

    // --- Judging (§14g "Judging while tasting") ---

    /**
     * What this viewer thinks of each item, as pressed here.
     *
     * The rows are the pages' first answers and are never refetched (`useTastingPages`), so after
     * a press the row is stale: what was pressed is kept here, over it, for the visit.
     */
    const [opinions, setOpinions] = useState<ReadonlyMap<string, UserMediaResult>>(() => new Map());
    const opinionOf = (item: MediaListItem): UserMediaResult =>
        opinions.get(item.id) ?? { rating: item.rating, favorite: item.favorite };
    const shown = current ? opinionOf(current.item) : null;
    const shownRef = useRef(shown);

    shownRef.current = shown;

    /** The answer over the picture, as the viewer gives it -- see `StageFlash`. */
    const flashControl = useStageFlash(currentId);
    const { flash } = flashControl;
    const { setOpinion: saveOpinion } = useStageOpinion(currentId ?? "", flashControl);

    /**
     * A pour plays straight through, lap after lap (§14j): it is a way into the library, not a
     * backlog, so what is rated in it stays in it. Only what fails or is deleted is passed over.
     */
    const playsStraight = set.kind === "library" && new URLSearchParams(set.filter).has("pour");

    /** Judged on this arrival, or -- a rating taken back -- not any more. */
    const judge = useCallback(
        (id: string, done: boolean) => {
            if (playsStraight) return;

            const on = serialRef.current;

            setJudgedHere((here) => {
                const ids = here.serial === on ? here.ids : new Set<string>();

                if (done) return { serial: on, ids: addTo(ids, id) };

                return { serial: on, ids: new Set([...ids].filter((other) => other !== id)) };
            });
        },
        [playsStraight]
    );

    const setOpinion = useCallback(
        (patch: UserMediaPatch) => {
            const item = current?.item;
            const before = shownRef.current;

            if (!item || !before) return;

            const after: UserMediaResult = {
                rating: "rating" in patch ? (patch.rating ?? null) : before.rating,
                favorite: patch.favorite ?? before.favorite,
            };

            setOpinions((previous) => new Map(previous).set(item.id, after));
            judge(item.id, after.rating !== null || after.favorite);
            saveOpinion(patch, {
                onStored: (stored) =>
                    setOpinions((previous) => new Map(previous).set(item.id, stored)),
                onFailed: () => {
                    // Back to what it was: the press did not take.
                    setOpinions((previous) => new Map(previous).set(item.id, before));
                    judge(item.id, before.rating !== null || before.favorite);
                },
            });
        },
        [current, judge, saveOpinion]
    );

    const rateItem = (value: number) => {
        const before = shownRef.current;

        if (before) setOpinion({ rating: ratingAfterPressing(value, before.rating) });
    };

    const toggleFavorite = () => {
        const before = shownRef.current;

        if (before) setOpinion({ favorite: !before.favorite });
    };

    /**
     * Another moment of the film on stage: a fresh segment in place of this arrival's, under a
     * new token, which is what makes the player seek to it. Here, or on the TV.
     */
    const [, setRerolls] = useState(0);

    const reroll = () => {
        if (onTv && tv) {
            tv.reroll();

            return;
        }

        if (!current || current.item.kind !== "video" || !serial) return;

        const existing = visits.current.get(serial);

        if (!existing?.segment) return;

        tokens.current += 1;
        visits.current.set(serial, {
            ...existing,
            segment: pickAnotherSegment(
                current.item.durationMs,
                clipMs,
                domainTailMs(getActiveDomain()),
                existing.segment
            ),
            token: tokens.current,
        });
        freezeRef.current?.();
        setHeld(false);
        setRefused(false);
        setRerolls((count) => count + 1);
    };

    // --- Seeking, and speed: the viewer's keys, in a taste ---

    const elementRef = useRef<HTMLVideoElement | null>(null);
    const [backSeconds, setBackSeconds] = useSkipBackSeconds();
    const [forwardSeconds, setForwardSeconds] = useSkipForwardSeconds();

    /** The speed is the item's, as it is in the viewer. */
    const [rate, setRate] = useState(1);
    const [rateFor, setRateFor] = useState(currentId);

    if (rateFor !== currentId) {
        setRateFor(currentId);
        setRate(1);
    }

    /**
     * To a place in the film on stage, and a whole taste from there: a new segment under a new
     * token, as another moment is. A hold is kept -- a held taste is being looked through.
     */
    const seekTaste = (atMs: number) => {
        if (onTv && tv) {
            tv.seekTo(atMs);

            return;
        }

        const existing = serial ? visits.current.get(serial) : undefined;

        if (!current || !serial || !existing?.segment) return;

        const next = segmentFrom(current.item.durationMs, clipMs, atMs);

        tokens.current += 1;
        visits.current.set(serial, { ...existing, segment: next, token: tokens.current });
        // At once, so a second press before the player has moved adds to the first.
        positionRef.current = next.startMs;
        setRerolls((count) => count + 1);
    };

    const seekBy = (ms: number) => {
        if (onTv && tv) {
            tv.seekTo(tv.filmPositionMs() + ms);

            return;
        }

        const here = serial ? visits.current.get(serial)?.segment : null;

        if (here) seekTaste(seekBase(positionRef.current, here) + ms);
    };

    const filmMs = (): number | null => {
        if (current?.item.kind !== "video") return null;
        if (current.item.durationMs) return current.item.durationMs;

        const seconds = elementRef.current?.duration ?? NaN;

        return Number.isFinite(seconds) ? seconds * 1_000 : null;
    };

    /** Performers said yes to here, for the caption: the rows are never refetched. */
    const [tagged, setTagged] = useState<ReadonlyMap<string, readonly string[]>>(() => new Map());
    /** Sources and keywords added here, likewise. */
    const [keyworded, setKeyworded] = useState<ReadonlyMap<string, readonly string[]>>(
        () => new Map()
    );

    const openTag = (field: QuickTagField) => {
        if (!current) return;

        setMenu(null);
        setTagging({ item: current.item, field });
    };

    const closeTag = useCallback(
        () => setTagging((open) => (open ? { ...open, field: null } : open)),
        []
    );

    const onTagAdded = ({ kind, scope, name }: AnyTagChoice) => {
        if (!tagging) return;

        const { id } = tagging.item;
        const addName = (names: ReadonlyMap<string, readonly string[]>) =>
            new Map(names).set(id, [...(names.get(id) ?? []), name]);

        if (kind === "performer") setTagged(addName);
        else if (scope === "public") setKeyworded(addName);

        // Tagging is judging, as the performer's yes is. A TV may have moved on from the item, and
        // then there is no arrival to wait out.
        if (id === currentId) judge(id, true);
        else if (!playsStraight) setJudged((previous) => addTo(previous, id));
    };

    const onTagSaid = (state: "saved" | "failed", text: string) => {
        if (!tagging) return;

        const { id, title } = tagging.item;

        if (state === "failed") {
            // The caption goes back to what the row says rather than show a name that did not take.
            const without = (names: ReadonlyMap<string, readonly string[]>) => {
                const next = new Map(names);

                next.delete(id);

                return next;
            };

            setTagged(without);
            setKeyworded(without);
        }

        // Over another item's picture by now, it says which it means.
        const said = id === currentId ? text : `${text} — ${title}`;

        flashControl.show(
            state === "failed"
                ? { state, subject: "refused", text: said }
                : { state, subject: "note", text: said }
        );
    };

    const suggestion = useStageSuggestion({
        itemId: currentId,
        nextId: upcoming?.id ?? null,
        flash: flashControl,
        onYes: (id) => judge(id, true),
        onTagged: (id, name) =>
            setTagged((previous) => new Map(previous).set(id, [...(previous.get(id) ?? []), name])),
    });

    // --- Controls ---

    const [pointerOnControls, setPointerOnControls] = useState(false);
    const holdControls = useCallback(
        // On a TV the controls are the remote, and stay up.
        () =>
            held ||
            helpOpen ||
            trashing !== null ||
            tagOpen ||
            menu !== null ||
            pointerOnControls ||
            !current ||
            onTv ||
            // A jump button's own strip of lengths.
            stageRef.current?.querySelector("[data-expanded]") != null,
        [held, helpOpen, trashing, tagOpen, menu, pointerOnControls, current, onTv]
    );
    const { idle, dismiss: dismissControls } = useDismissableIdleControls(true, holdControls);

    const togglePlay = useCallback(() => {
        setRefused(false);
        setHeld((value) => !value);
    }, []);

    /** The transport, which drives the TV while the tasting is on one. */
    const playPause = onTv && tv ? tv.togglePlay : togglePlay;
    const move = (direction: 1 | -1) => (onTv && tv ? tv.step(direction) : step(direction));
    const toggleMute = () => (onTv && tv ? tv.toggleMute() : setMuted(!muted));

    const openItem = useCallback(() => {
        if (!current) return;

        saveTastingPosition({ filter, page: current.position.page, itemId: current.item.id });

        /**
         * The address, and the page the item sits on, so the viewer knows which set it is in and
         * where -- and can offer the next item and warm it, from the same cache (§14f).
         */
        const address = new URLSearchParams(window.location.search);

        address.set("page", String(current.position.page));
        rememberReturnTo(`${window.location.pathname}?${address.toString()}`);

        /**
         * Opened as a tile is (§14, "Waiting"): the stage's edge is lit at once, the item is
         * warmed, and the viewer is navigated to with its details in hand. The show plays on
         * meanwhile; the item opened is the one on screen when it was asked for.
         */
        const go = () =>
            open({
                id: current.item.id,
                href: `/media/${encodeURIComponent(current.item.id)}`,
                marker: stageRef.current,
                picture: current.item.coverUrl,
            });

        // On a TV, the TV goes too: the whole film from the moment the taste was at, and the
        // item page arrives agreed with it.
        if (onTv && tv) {
            void tv.playWhole(current.item.id).then(go);
        } else {
            go();
        }
    }, [current, filter, open, onTv, tv]);

    /** The same set as a wall, at this item (§14f). */
    const toShowcase = () => {
        if (current) {
            saveShowcasePosition({
                filter,
                page: current.position.page,
                fraction: 0,
                itemId: current.item.id,
            });
        }

        onShowcase();
    };

    // The viewer's keys (§14 "Hotkeys"), wherever a taste has something for them to do.
    useStageKeys(
        "tasting",
        {
            play: playPause,
            next: () => move(1),
            previous: () => move(-1),
            seek: (press) =>
                seekBy(
                    (press.startsWith("Shift+") ? 30 : 5) *
                        (press.endsWith("Left") ? -1 : 1) *
                        1_000
                ),
            jump: (press) => seekBy((press === "j" ? -backSeconds : forwardSeconds) * 1_000),
            percent: (press) => {
                const length = filmMs();

                if (length !== null) seekTaste((length * Number(press.slice(-1))) / 10);
            },
            frame: (press) => {
                if (held && !onTv) seekBy((press === "," ? -1_000 : 1_000) / 30);
            },
            speed: (press) => {
                if (videoOnStage && !onTv) {
                    setRate(press === "-" || press === "_" ? slowerRate : fasterRate);
                }
            },
            mute: toggleMute,
            fullscreen: toggleFullscreen,
            rate: (press) => rateItem(Number(press.slice(-1))),
            favourite: toggleFavorite,
            // The viewer's Delete (§14j), for somebody who may delete.
            trash: () => {
                if (current && hasScope("delete")) setTrashing(current.item.id);
            },
            confirm: () => suggestion?.onYes(),
            anyTag: () => openTag("any"),
            anotherMoment: reroll,
            open: openItem,
            help: () => setHelpOpen(true),
            close: () => {
                // In full screen the browser takes Escape to leave it; only after that does it
                // mean leaving the tasting.
                if (!document.fullscreenElement) onExit();
            },
        },
        !helpOpen && trashing === null && !tagOpen && menu === null,
        (field) => {
            if (field !== "note") openTag(field);
        }
    );

    /**
     * A click on the picture pauses, a swipe steps, and a double-tap on a side seeks.
     *
     * A finger on the picture shows the controls or hides them and never pauses -- the player's
     * rule, YouTube's (`usePictureTap`): somebody reaching for the transport should not stop the
     * show on the way.
     */
    const pictureTap = usePictureTap(idle, true, dismissControls);
    const swipe = useSwipe(move);
    const onTouchEnd = useDoubleTap((direction) =>
        seekBy((direction === -1 ? -backSeconds : forwardSeconds) * 1_000)
    );

    const onPointerDown = (event: React.PointerEvent) => {
        swipe.onPointerDown(event);
        pictureTap.onPointerDown(event);
    };

    const onClick = () => {
        // A swipe has already done its work. What the tap recorded is overwritten by the next one.
        if (swipe.wasSwipe() || !current) return;

        pictureTap.tap(playPause);
    };

    // --- What is on screen ---

    const firstPage = pages.get(0);
    const emptySet = firstPage !== undefined && firstPage.items.length === 0 && !firstPage.hasMore;
    const waitingOn = !current && result?.kind === "need" ? result.page : null;

    return (
        <>
            <div
                ref={attachContainer}
                className={classes.stage}
                data-idle={idle || undefined}
                onPointerDown={onPointerDown}
                onPointerUp={swipe.onPointerUp}
                onPointerCancel={swipe.onPointerCancel}
                onTouchEnd={onTouchEnd}
                onClick={onClick}
            >
                <div className={classes.layer} data-live={videoLayer?.live || undefined}>
                    {videoLayer && !onTv && (
                        <VideoPlayer
                            bare
                            warmSource="tasting"
                            mediaId={videoLayer.item.id}
                            durationMs={videoLayer.item.durationMs}
                            spriteVttUrl={null}
                            poster={videoLayer.item.coverUrl}
                            span={videoLayer.span}
                            held={!videoLayer.live || paused}
                            muted={muted}
                            rate={videoLayer.live ? rate : 1}
                            elementRef={videoLayer.live ? elementRef : undefined}
                            reportProgress={false}
                            positionRef={videoLayer.live ? positionRef : undefined}
                            freezeRef={freezeRef}
                            preloadMediaId={videoLayer.preload?.id ?? null}
                            preloadStartMs={videoLayer.preload?.startMs ?? null}
                            onSpanEnded={videoLayer.live ? () => finished(serial) : undefined}
                            onEnded={videoLayer.live ? () => finished(serial) : undefined}
                            onUnplayable={() => videoLayerId && giveUp(videoLayerId)}
                            onPlayRefused={
                                videoLayer.live
                                    ? () => {
                                          setHeld(true);
                                          setRefused(true);
                                      }
                                    : undefined
                            }
                        />
                    )}
                </div>

                <div className={classes.layer} data-live={photoLayer?.live || undefined}>
                    {photoLayer && !onTv && (
                        <StillSlots
                            warmSource="tasting-still"
                            cued={!photoLayer.live}
                            mediaId={photoLayer.item.id}
                            src={streamUrl(photoLayer.item.id)}
                            alt={photoLayer.item.title}
                            preloadMediaId={photoPreload?.id ?? null}
                            preloadSrc={photoPreload ? streamUrl(photoPreload.id) : null}
                            onPaintable={setPaintedId}
                            onFailed={giveUp}
                        />
                    )}
                </div>

                {onTv && tv && (
                    <div className={classes.castCover}>
                        {current?.item.coverUrl && (
                            // The cover the grid already fetched, as the stills are (§14).
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={current.item.coverUrl} alt="" />
                        )}
                        <CastGlyph size={36} />
                        <Text size="sm">
                            {tv.message ?? `Tasting on ${tv.deviceName ?? "the TV"}`}
                        </Text>
                    </div>
                )}

                {tv?.message && !onTv && (
                    <Text size="sm" className={classes.castNote}>
                        {tv.message}
                    </Text>
                )}

                {current && onTv && tv && (
                    <div className={classes.progress} aria-hidden>
                        <div
                            className={classes.progressFill}
                            style={{ transform: `scaleX(${tv.progress})` }}
                        />
                    </div>
                )}

                {current && !onTv && (
                    <div className={classes.progress} aria-hidden>
                        {videoOnStage ? (
                            <div ref={progressRef} className={classes.progressFill} />
                        ) : (
                            <div
                                // Remounted per arrival, which is what restarts the sweep; paused in
                                // place rather than reset, as the viewer's dwell line is.
                                key={serial}
                                className={classes.progressDwell}
                                data-held={!dwell.running || undefined}
                                style={
                                    {
                                        "--ps-dwell": `${visit?.holdMs ?? 0}ms`,
                                    } as React.CSSProperties
                                }
                            />
                        )}
                    </div>
                )}

                {!current && (
                    <div className={classes.centre}>
                        {waitingOn !== null && errorPage === waitingOn ? (
                            <Stack align="center" gap="sm">
                                <Text c="dimmed" size="sm">
                                    The next part of this set did not load.
                                </Text>
                                <Button variant="light" onClick={retry}>
                                    Try again
                                </Button>
                            </Stack>
                        ) : result?.kind === "none" ? (
                            <Text c="dimmed" size="sm" ta="center" px="md">
                                {emptySet
                                    ? "Nothing here to taste."
                                    : judged.size > 0
                                      ? "Everything here has been judged."
                                      : "Nothing here can be played in this browser yet."}
                            </Text>
                        ) : (
                            <Loader color="brass" type="dots" />
                        )}
                    </div>
                )}

                {refused && held && current && !onTv && (
                    <button
                        type="button"
                        className={classes.start}
                        aria-label="Start the tasting"
                        onClick={(event) => {
                            event.stopPropagation();
                            togglePlay();
                        }}
                    >
                        <PlayGlyph />
                    </button>
                )}

                <StageFlash message={flash} />

                <TastingControls
                    hidden={idle}
                    caption={
                        current
                            ? {
                                  title: current.item.title,
                                  performers: [
                                      ...new Set([
                                          ...current.item.performers,
                                          ...(tagged.get(current.item.id) ?? []),
                                      ]),
                                  ],
                                  morePerformers:
                                      current.item.performerCount - current.item.performers.length,
                                  tags: [
                                      ...new Set([
                                          ...current.item.tags.map((tag) => tag.name),
                                          ...(keyworded.get(current.item.id) ?? []),
                                      ]),
                                  ],
                                  moreTags: current.item.tagCount - current.item.tags.length,
                              }
                            : null
                    }
                    held={onTv && tv ? !tv.playing : held}
                    muted={onTv && tv ? tv.muted : muted}
                    itemId={current?.item.id ?? null}
                    isFullscreen={isFullscreen}
                    clipSeconds={clipSeconds}
                    photoSeconds={photoSeconds}
                    menu={menu}
                    onMenu={setMenu}
                    onClipSeconds={setClipSeconds}
                    onPhotoSeconds={setPhotoSeconds}
                    onTogglePlay={playPause}
                    onPrevious={() => move(-1)}
                    onNext={() => move(1)}
                    onToggleMute={toggleMute}
                    skip={{
                        backSeconds,
                        forwardSeconds,
                        onBackSeconds: setBackSeconds,
                        onForwardSeconds: setForwardSeconds,
                        onSkip: seekBy,
                        possible: current?.item.kind === "video",
                    }}
                    speed={videoOnStage && !onTv ? { rate, onRate: setRate } : null}
                    onOpen={openItem}
                    onTag={() => openTag("any")}
                    onShowcase={toShowcase}
                    onToggleFullscreen={toggleFullscreen}
                    onClose={onExit}
                    onPointerOnControls={setPointerOnControls}
                    cast={
                        tv
                            ? {
                                  active: onTv,
                                  label: onTv
                                      ? `Stop casting to ${tv.deviceName ?? "the TV"}`
                                      : "Taste on a TV",
                                  onCast: onTv ? tv.stop : tv.start,
                              }
                            : null
                    }
                    judge={
                        current && shown
                            ? {
                                  rating: shown.rating,
                                  favorite: shown.favorite,
                                  onOpinion: setOpinion,
                                  celebration: flash && isGrand(flash) ? flash : null,
                                  canReroll: current.item.kind === "video",
                                  onReroll: reroll,
                              }
                            : null
                    }
                    suggestion={suggestion}
                />
            </div>
            {/* Beside the stage rather than in it: a click in it is not a click on the picture. */}
            <ViewerKeysHelp opened={helpOpen} onClose={() => setHelpOpen(false)} mode="tasting" />
            {/* The name in the key keeps it apart from the trash dialogue's, keyed by an item too. */}
            {tagging && (
                <TastingTag
                    key={`tag:${tagging.item.id}`}
                    mediaId={tagging.item.id}
                    field={tagging.field}
                    onClose={closeTag}
                    onSaid={onTagSaid}
                    onAdded={onTagAdded}
                />
            )}
            {trashing !== null && (
                <TastingTrash
                    key={trashing}
                    mediaId={trashing}
                    onClose={() => setTrashing(null)}
                    onDeleted={(trashed) => {
                        setTrashing(null);
                        // Gone from the library, so gone from the set: passed over from now on.
                        for (const id of trashed) giveUp(id);
                        move(1);
                    }}
                />
            )}
        </>
    );
};
