"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { MediaListItem } from "@private-stock/core";

import { useCastLinks } from "@/lib/api/media";
import { QUEUE_BATCH, QUEUE_LOW_WATER } from "@/lib/cast/castQueue";
import { useCast, type TasteCut } from "@/lib/cast/CastProvider";
import { nextFilms, tasteCut } from "@/lib/tasting/castTastes";
import { segmentFrom } from "@/lib/tasting/segment";
import type { Pages, Position } from "@/lib/tasting/sequence";

/**
 * The tasting on a TV (§14g, "On a TV"): its films, a taste of each, played by the TV from a
 * queue of cuts the server makes, round and round -- so the show goes on with the phone asleep.
 *
 * The phone is the remote while it lasts: hold, previous, next, mute, another moment, and Open,
 * which hands the TV the whole film from the moment it was showing. A rating or a heart given
 * from the remote is the stage's, about the item the TV is on (§14g "Judging while tasting").
 */

/**
 * Played tastes kept at the head of the TV's queue: a few, for Previous. The rest are dropped as
 * the queue is topped up, and come round again at its tail with a fresh moment.
 */
const KEEP_PLAYED = 3;

interface TastingCastOptions {
    current: { position: Position; item: MediaListItem } | null;
    pages: Pages;
    failed: ReadonlySet<string>;
    ensure: (page: number) => void;
    clipMs: number;
    /** The cut for a film's taste: its moment, for the clip length as it is now. */
    cutFor: (item: MediaListItem) => TasteCut;
    /** A different cut of the same film than `previous`, for "another moment". */
    anotherCutFor: (item: MediaListItem, previous: TasteCut | null) => TasteCut;
    /** The TV has moved to this item: the stage follows it, so Open and the title are its. */
    follow: (position: Position, itemId: string) => void;
}

export interface TastingCast {
    /** A TV can be reached, so the cast control is offered. */
    available: boolean;
    /** The TV is playing a tasting: the stage is its remote, and plays nothing itself. */
    active: boolean;
    /** On its way to a TV, from the press until the TV has it: the stage holds meanwhile. */
    starting: boolean;
    deviceName: string | null;
    playing: boolean;
    muted: boolean;
    /** How far through the taste on the TV, from 0 to 1. */
    progress: number;
    /** What went wrong on the way to the TV, if anything did. */
    message: string | null;
    start: () => void;
    stop: () => void;
    togglePlay: () => void;
    step: (direction: 1 | -1) => void;
    toggleMute: () => void;
    /** Put the whole film on the TV, from the moment the taste was at; resolves once it is. */
    playWhole: (itemId: string) => Promise<void>;
    /** Another moment of the film the TV is on. */
    reroll: () => void;
    /** Where in its film the TV is. */
    filmPositionMs: () => number;
    /** The film the TV is on, from here: a fresh cut. Nothing while one is being made. */
    seekTo: (atMs: number) => void;
}

export const useTastingCast = (options: TastingCastOptions): TastingCast | null => {
    const cast = useCast();
    const mint = useCastLinks();
    const [message, setMessage] = useState<string | null>(null);
    const [starting, setStarting] = useState(false);

    const latest = useRef({ ...options, cast, mint });

    latest.current = { ...options, cast, mint };

    /** Where each queued film was found and how it was cut, for following and for Open. */
    const queued = useRef(new Map<string, { position: Position; cut: TasteCut }>());
    const refused = useRef(new Set<string>());

    const active = (cast?.connected ?? false) && (cast?.tv.tasting ?? false);
    const busy = cast?.busy ?? false;
    const tvId = active ? (cast?.tv.mediaId ?? null) : null;

    /** Mint links for these films and turn them into tastes; what the server refused is noted. */
    const tastesFor = useCallback(
        async (films: Array<{ item: MediaListItem; position: Position }>) => {
            const { mint: links, cutFor } = latest.current;
            const { links: minted } = await links.mutateAsync(films.map((film) => film.item.id));
            const byId = new Map(films.map((film) => [film.item.id, film]));
            const granted = new Set(minted.map((link) => link.mediaId));

            for (const film of films) {
                if (!granted.has(film.item.id)) refused.current.add(film.item.id);
            }

            return minted.flatMap((link) => {
                const film = byId.get(link.mediaId);

                if (!film) return [];

                const cut = cutFor(film.item);

                queued.current.set(link.mediaId, { position: film.position, cut });

                return [{ link, cut }];
            });
        },
        []
    );

    const start = useCallback(() => {
        const { cast: session, current, pages, failed } = latest.current;

        if (!session || !current) return;

        setMessage(null);
        // Busy through the device picker, as the item page's Cast is.
        session.setBusy(true);
        setStarting(true);

        void (session.connected ? Promise.resolve(true) : session.connect())
            .then(async (ok) => {
                if (!ok) return;

                const head =
                    current.item.kind === "video" && !failed.has(current.item.id)
                        ? [{ item: current.item, position: current.position }]
                        : [];
                const { films } = nextFilms(
                    pages,
                    current.position,
                    failed,
                    new Set(head.map((film) => film.item.id)),
                    QUEUE_BATCH - head.length
                );

                queued.current = new Map();
                refused.current = new Set();

                const tastes = await tastesFor([...head, ...films]);

                if (tastes.length === 0) {
                    setMessage("Nothing here can be tasted on a TV.");

                    return;
                }

                await session.playTastes(tastes);
            })
            .catch(() => setMessage("The TV couldn't start the tasting."))
            .finally(() => {
                session.setBusy(false);
                setStarting(false);
            });
    }, [tastesFor]);

    // Keep enough queued, checked again whenever the page comes back into view -- a phone
    // woken for a moment refills the queue then, as the item page's does.
    const [shownAt, setShownAt] = useState(0);

    useEffect(() => {
        const onShow = () => {
            if (document.visibilityState === "visible") setShownAt(Date.now());
        };

        document.addEventListener("visibilitychange", onShow);

        return () => document.removeEventListener("visibilitychange", onShow);
    }, []);

    const pages = options.pages;

    useEffect(() => {
        const { cast: session, failed, ensure } = latest.current;

        if (!session || !active || busy || !tvId) return;

        const book = session.book.current;
        const at = book.queuedIds.indexOf(tvId);

        // A queue this tab did not build -- a reloaded tab -- is left to go round as it is.
        if (at === -1 || book.queuedIds.length - at - 1 >= QUEUE_LOW_WATER) return;

        // Played tastes make way first, so they can come round again at the tail.
        session.trimPlayed(KEEP_PLAYED);

        const tail = book.queuedIds.at(-1);
        const from = tail ? queued.current.get(tail)?.position : undefined;

        if (!from) return;

        const { films, need } = nextFilms(
            pages,
            from,
            failed,
            new Set([...book.queuedIds, ...refused.current]),
            QUEUE_BATCH
        );

        if (need !== null) ensure(need);
        if (films.length === 0) return;

        session.setBusy(true);
        void tastesFor(films)
            .then((tastes) => session.appendTastes(tastes))
            // A queue that could not be topped up still goes round what it has.
            .catch(() => undefined)
            .finally(() => session.setBusy(false));
    }, [active, busy, tvId, pages, shownAt, tastesFor]);

    // The stage follows the TV, so the title, Open and a stop all mean what the TV is showing.
    useEffect(() => {
        if (!tvId) return;

        const known = queued.current.get(tvId)?.position;

        if (known) {
            latest.current.follow(known, tvId);

            return;
        }

        // A queue from before a reload: wherever the item is among the pages fetched.
        for (const [page, data] of latest.current.pages) {
            const index = data.items.findIndex((item) => item.id === tvId);

            if (index !== -1) {
                latest.current.follow({ page, index }, tvId);

                return;
            }
        }
    }, [tvId]);

    const playWhole = useCallback(async (itemId: string) => {
        const { cast: session, mint: links } = latest.current;

        if (!session) return;

        const cut = queued.current.get(itemId)?.cut;
        const into = session.tv.mediaId === itemId ? session.tv.positionMs : 0;

        session.setBusy(true);

        try {
            const { links: minted } = await links.mutateAsync([itemId]);
            const link = minted[0];

            if (link?.mediaId !== itemId) {
                setMessage("This item can't be played on a TV yet.");

                return;
            }

            await session.play([link], (cut?.startMs ?? 0) + into);
            // The item page arrives agreed with the TV, so it neither loads it again nor
            // follows anywhere.
            session.book.current.agreedId = itemId;
        } catch {
            setMessage("The TV couldn't start this item.");
        } finally {
            session.setBusy(false);
        }
    }, []);

    /** The taste on the TV, cut afresh from another part of the same film. */
    const recut = useCallback((choose: (item: MediaListItem, now: TasteCut | null) => TasteCut) => {
        const { cast: session, mint: links, current } = latest.current;

        if (!session || session.busy || !current || current.item.kind !== "video") return;

        const id = current.item.id;
        const known = queued.current.get(id);
        const cut = choose(current.item, known?.cut ?? null);

        // Busy so the page leaves the TV alone while its queue is rearranged under it.
        session.setBusy(true);

        void links
            .mutateAsync([id])
            .then(async ({ links: minted }) => {
                const link = minted[0];

                if (link?.mediaId !== id) {
                    setMessage("This item can't be played on a TV yet.");

                    return;
                }

                await session.replaceCurrentTaste({ link, cut });
                // Open hands the TV the whole film from this moment now.
                queued.current.set(id, { position: known?.position ?? current.position, cut });
            })
            .catch(() => setMessage("The TV couldn't play another moment."))
            .finally(() => session.setBusy(false));
    }, []);

    const filmPositionMs = (): number => {
        const { cast: session, current } = latest.current;
        const cut = current ? queued.current.get(current.item.id)?.cut : undefined;

        return (cut?.startMs ?? 0) + (session?.tv.positionMs ?? 0);
    };

    const seekTo = (atMs: number) =>
        recut((item, now) => {
            const lengthMs = now?.lengthMs ?? latest.current.clipMs;
            const { startMs, endMs } = segmentFrom(item.durationMs, lengthMs, atMs);

            // A whole taste of it: a cut runs to a length of its own, and the film's last half
            // second is not worth a trip to the server.
            return tasteCut(
                { startMs: Math.max(0, Math.min(startMs, endMs - lengthMs)), endMs },
                lengthMs
            );
        });

    if (!cast || (!cast.available && !cast.connected)) {
        return null;
    }

    return {
        available: true,
        active,
        starting,
        deviceName: cast.deviceName,
        playing: cast.tv.playing,
        muted: cast.tv.muted,
        progress:
            active && cast.tv.durationMs > 0
                ? Math.min(1, Math.max(0, cast.tv.positionMs / cast.tv.durationMs))
                : 0,
        message,
        start,
        stop: cast.disconnect,
        // A TV whose queue was stopped has nothing to resume: the tasting starts again.
        togglePlay: () => (cast.tv.loaded ? cast.togglePlay() : start()),
        step: cast.stepQueue,
        toggleMute: cast.toggleMute,
        playWhole,
        reroll: () => recut(latest.current.anotherCutFor),
        filmPositionMs,
        seekTo,
    };
};
