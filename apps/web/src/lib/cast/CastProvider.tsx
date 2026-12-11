"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type MutableRefObject,
} from "react";

import type { MediaTokens } from "@private-stock/core";

import { loadCastSdk } from "./castSdk";

/**
 * The Cast session, for the whole app (§11, casting).
 *
 * In the layout rather than the player because a cast outlives the page that started it: Next
 * and Prev move to another item page, and the TV has to stay connected through that, as it does
 * when the phone sleeps and the tab is reopened later -- the SDK rejoins the session by itself
 * (`ORIGIN_SCOPED`) and this is where that is noticed.
 *
 * The receiver is Google's Default Media Receiver: it plays a URL it is given, which is all this
 * needs, and it means there is no receiver app of ours to host or register.
 */

export type CastLink = MediaTokens["links"][number];

/** What the TV is doing, as far as the sender knows. */
export interface TvState {
    /** The item it has loaded, from the `customData` we sent with it; null when it has none. */
    mediaId: string | null;
    /**
     * The TV has an item loaded -- playing, paused or buffering -- whether or not it is one we
     * recognise. What play/pause goes by: an item whose `mediaId` cannot be read for a moment is
     * still to be paused, not loaded again from the top.
     */
    loaded: boolean;
    playing: boolean;
    positionMs: number;
    durationMs: number;
    muted: boolean;
    /** The item played to its end and the TV stopped there -- the end of a queue, or of one item. */
    finished: boolean;
    /**
     * What the TV is playing is a tasting's queue of cut tastes (§14g, "On a TV"), not an item
     * page's films. From what the TV says it is playing, so a reloaded tab still knows, and from
     * the book (`CastBook.tasting`) while it says nothing.
     */
    tasting: boolean;
}

/** A few seconds of a film, cut by the server, for a tasting on a TV. */
export interface TasteCut {
    startMs: number;
    lengthMs: number;
}

/**
 * Bookkeeping that belongs to the session rather than to any one page.
 *
 * `agreedId` is the item the page and the TV last agreed on (see `castQueue.ts`). `queuedIds` is
 * the queue as this tab built it. `refused` is what the server declined to cast, so it is not
 * asked again. `leaving` is the item the TV was just told to leave: for a moment after a load
 * the TV still reports it, and that must not read as the TV having moved there by itself.
 * `finished` is what has been reported as played to the end since the queue was loaded -- a
 * finish counts a view, so each is reported once. `tasting` is whether the last queue this tab
 * loaded was a tasting's, for the moments the TV does not say what it is playing.
 */
export interface CastBook {
    agreedId: string | null;
    queuedIds: string[];
    refused: Set<string>;
    leaving: string | null;
    finished: Set<string>;
    tasting: boolean;
}

interface CastValue {
    /** The SDK is up and a TV can be reached. */
    available: boolean;
    connected: boolean;
    deviceName: string | null;
    tv: TvState;
    book: MutableRefObject<CastBook>;
    /** A load or top-up is in flight; the page leaves the TV alone until it settles. */
    busy: boolean;
    setBusy: (busy: boolean) => void;
    connect: () => Promise<boolean>;
    disconnect: () => void;
    /** Replace whatever the TV has with these, starting the first at `startMs`. */
    play: (links: CastLink[], startMs: number) => Promise<void>;
    /** Add these to the end of the TV's queue. */
    append: (links: CastLink[]) => Promise<void>;
    /** Drop whatever is queued after the item playing. */
    trimAfterCurrent: () => void;
    /** Replace whatever the TV has with these tastes, round and round. */
    playTastes: (tastes: Array<{ link: CastLink; cut: TasteCut }>) => Promise<void>;
    /** Add these tastes to the end of the TV's queue. */
    appendTastes: (tastes: Array<{ link: CastLink; cut: TasteCut }>) => Promise<void>;
    /** Move the TV's queue on, or back, by one. */
    stepQueue: (direction: 1 | -1) => void;
    /** Play another taste of the film the TV is on, in its place in the queue. */
    replaceCurrentTaste: (taste: { link: CastLink; cut: TasteCut }) => Promise<void>;
    /** Drop all but `keep` of what the TV has already played, so a long tasting's queue stays short. */
    trimPlayed: (keep: number) => void;
    togglePlay: () => void;
    seekTo: (ms: number) => void;
    toggleMute: () => void;
    /** Stop the TV's media, keeping the session. */
    stopMedia: () => void;
    /**
     * Where the TV last said it was, when the session was ended for want of an answer -- once,
     * then null. The bar's own clock kept counting after the TV went, so it is not the answer.
     */
    takeLostPosition: () => { mediaId: string | null; positionMs: number } | null;
}

const IDLE_TV: TvState = {
    mediaId: null,
    loaded: false,
    playing: false,
    positionMs: 0,
    durationMs: 0,
    muted: false,
    finished: false,
    tasting: false,
};

const emptyBook = (): CastBook => ({
    agreedId: null,
    queuedIds: [],
    refused: new Set(),
    leaving: null,
    finished: new Set(),
    tasting: false,
});

const CastContext = createContext<CastValue | null>(null);

/** The address a TV fetches: the configured cast port, or this page's own origin. */
const castUrl = (link: CastLink): string =>
    link.url ?? new URL(link.path, window.location.origin).href;

const queueItemFor = (link: CastLink, startMs: number): chrome.cast.media.QueueItem => {
    const info = new chrome.cast.media.MediaInfo(castUrl(link), link.contentType);

    info.streamType = chrome.cast.media.StreamType.BUFFERED;
    // How the TV's item is recognised again -- the URL carries a token that changes per mint.
    info.customData = { mediaId: link.mediaId };

    const item = new chrome.cast.media.QueueItem(info);

    item.autoplay = true;
    item.startTime = startMs / 1000;

    return item;
};

/**
 * How long a call to the TV may go unanswered before it counts as failed.
 *
 * The SDK answers every call with a callback -- except when the TV has gone away, when it can
 * answer neither way, ever. A load that never settles held `busy` for good, and with it every
 * sync and top-up after it: the page stopped following the TV and nothing said why.
 */
const CALL_TIMEOUT_MS = 30_000;

/** The SDK's callback-style calls, as promises that settle even when the TV does not answer. */
const call = (
    run: (done: () => void, fail: (error: chrome.cast.Error) => void) => void,
    timeoutMs: number = CALL_TIMEOUT_MS
) =>
    new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("The TV did not answer")), timeoutMs);

        run(
            () => {
                clearTimeout(timer);
                resolve();
            },
            (error) => {
                clearTimeout(timer);
                reject(error);
            }
        );
    });

/**
 * How often a connected TV is asked whether it is still there, and how many unanswered asks in a
 * row mean it is not.
 *
 * Turning a TV off does not end the session as the phone sees it: Chrome on Android can go on
 * reporting it connected for many minutes, and the clock in the bar keeps counting, because the
 * SDK estimates it locally between reports. Meanwhile the player here is held paused for a TV that
 * is not there. So the sender asks, and ends the session itself when nobody answers. Two misses
 * rather than one, so a moment of bad Wi-Fi does not drop a cast that is working.
 */
const PROBE_EVERY_MS = 10_000;
const PROBE_TIMEOUT_MS = 8_000;
const PROBE_MISSES = 2;

/** The media channel: what a TV with nothing loaded is asked on, to see whether it is there. */
const MEDIA_NAMESPACE = "urn:x-cast:com.google.cast.media";

/**
 * A taste: the item's stream with `taste=<startMs>-<lengthMs>`, which the server answers with a
 * short MP4 that ends where the taste does -- the Default Media Receiver has no out point of its
 * own (§14g, "On a TV").
 */
const tasteItemFor = (link: CastLink, cut: TasteCut): chrome.cast.media.QueueItem => {
    const url = new URL(castUrl(link));

    url.searchParams.set("taste", `${cut.startMs}-${cut.lengthMs}`);

    const info = new chrome.cast.media.MediaInfo(url.href, "video/mp4");

    info.streamType = chrome.cast.media.StreamType.BUFFERED;
    info.customData = { mediaId: link.mediaId, taste: true };

    const item = new chrome.cast.media.QueueItem(info);

    item.autoplay = true;
    item.startTime = 0;
    // Fetched while the one before plays, so the server's cut is made before it is needed.
    item.preloadTime = Math.min(8, cut.lengthMs / 2000);

    return item;
};

/**
 * By the address as well as the `customData`: a receiver that reports an item without the data
 * sent with it would otherwise read as not tasting, and the tasting would play here too.
 */
const isTaste = (info: chrome.cast.media.MediaInfo): boolean => {
    const data: unknown = info.customData;

    return (
        Boolean(data && typeof data === "object" && "taste" in data && data.taste === true) ||
        /[?&]taste=/.test(info.contentId ?? "")
    );
};

const mediaIdOf = (info: chrome.cast.media.MediaInfo | null | undefined): string | null => {
    const data: unknown = info?.customData;

    return data && typeof data === "object" && "mediaId" in data && typeof data.mediaId === "string"
        ? data.mediaId
        : null;
};

export const CastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [castState, setCastState] = useState<string | null>(null);
    const [tv, setTv] = useState<TvState>(IDLE_TV);
    const [deviceName, setDeviceName] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const book = useRef<CastBook>(emptyBook());
    const lostRef = useRef<{ mediaId: string | null; positionMs: number } | null>(null);
    const playerRef = useRef<{
        player: cast.framework.RemotePlayer;
        controller: cast.framework.RemotePlayerController;
    } | null>(null);

    useEffect(() => {
        let cancelled = false;
        let unbind = () => undefined as void;

        void loadCastSdk().then((ok) => {
            // The sender can say it is available before its framework global exists -- seen on a
            // local server, where it threw on every page load. No framework, no casting.
            if (!ok || cancelled || typeof cast === "undefined") return;

            const context = cast.framework.CastContext.getInstance();

            context.setOptions({
                receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
                autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
            });

            const player = new cast.framework.RemotePlayer();
            const controller = new cast.framework.RemotePlayerController(player);

            playerRef.current = { player, controller };

            const read = () => {
                const session = context.getCurrentSession();
                // The media session, for what the remote player does not carry: why it went idle,
                // and which item it was on when it did -- the player can drop its media info then.
                const media = session?.getMediaSession() ?? null;
                const finished =
                    media?.playerState === chrome.cast.media.PlayerState.IDLE &&
                    media.idleReason === chrome.cast.media.IdleReason.FINISHED;
                const info = player.mediaInfo ?? media?.media;
                const loaded =
                    (player.isMediaLoaded &&
                        player.playerState !== chrome.cast.media.PlayerState.IDLE) ||
                    (media !== null && media.playerState !== chrome.cast.media.PlayerState.IDLE);

                setDeviceName(session?.getCastDevice().friendlyName ?? null);
                setTv(
                    player.isConnected
                        ? {
                              mediaId: mediaIdOf(player.mediaInfo) ?? mediaIdOf(media?.media),
                              loaded,
                              tasting: info ? isTaste(info) : book.current.tasting,
                              playing:
                                  !player.isPaused &&
                                  player.playerState !== chrome.cast.media.PlayerState.IDLE,
                              positionMs: player.currentTime * 1000,
                              durationMs: player.duration * 1000,
                              muted: player.isMuted,
                              finished,
                          }
                        : IDLE_TV
                );
            };

            const onState = (event: cast.framework.CastStateEventData) => {
                setCastState(event.castState);

                // A session that ended, from here or from the TV's own remote, takes its
                // bookkeeping with it.
                if (event.castState !== cast.framework.CastState.CONNECTED) {
                    book.current = emptyBook();
                    // Whatever was in flight was for the session that ended.
                    setBusy(false);
                }

                watch();
                read();
            };

            /**
             * A session ended from elsewhere -- the TV's remote, the phone's notification, another
             * sender -- is not always passed on as a change of cast state: the TV went back to its
             * home screen and the bar here stayed a remote until the page was reloaded. So the
             * session's own word is heard as well, and when it says it has stopped while the
             * framework still says connected, the framework is told.
             */
            let watched: chrome.cast.Session | null = null;

            const onAlive = (alive: boolean) => {
                if (alive) return;

                book.current = emptyBook();
                setBusy(false);

                if (context.getCastState() === cast.framework.CastState.CONNECTED) {
                    // `false`: the TV has already stopped; there is nothing to ask it.
                    context.endCurrentSession(false);
                }

                setCastState(context.getCastState());
                read();
            };

            const watch = () => {
                const current = context.getCurrentSession()?.getSessionObj() ?? null;

                if (current === watched) return;

                watched?.removeUpdateListener(onAlive);
                watched = current;
                watched?.addUpdateListener(onAlive);
            };

            const onSession = (event: cast.framework.SessionStateEventData) => {
                if (event.sessionState === cast.framework.SessionState.SESSION_ENDED) {
                    book.current = emptyBook();
                    setBusy(false);
                }

                watch();
                setCastState(context.getCastState());
                read();
            };

            // A page Android froze in the background can come back having missed the end of the
            // session; it looks again on its return rather than trusting what it last heard.
            const onShow = () => {
                if (document.visibilityState !== "visible") return;

                watch();
                setCastState(context.getCastState());
                read();
            };

            context.addEventListener(
                cast.framework.CastContextEventType.CAST_STATE_CHANGED,
                onState
            );
            context.addEventListener(
                cast.framework.CastContextEventType.SESSION_STATE_CHANGED,
                onSession
            );
            controller.addEventListener(cast.framework.RemotePlayerEventType.ANY_CHANGE, read);
            document.addEventListener("visibilitychange", onShow);
            setCastState(context.getCastState());
            watch();
            read();

            unbind = () => {
                context.removeEventListener(
                    cast.framework.CastContextEventType.CAST_STATE_CHANGED,
                    onState
                );
                context.removeEventListener(
                    cast.framework.CastContextEventType.SESSION_STATE_CHANGED,
                    onSession
                );
                document.removeEventListener("visibilitychange", onShow);
                watched?.removeUpdateListener(onAlive);
                controller.removeEventListener(
                    cast.framework.RemotePlayerEventType.ANY_CHANGE,
                    read
                );
            };
        });

        return () => {
            cancelled = true;
            unbind();
        };
    }, []);

    const connected = castState === "CONNECTED";

    /** Ask the TV, now and then, whether it is still there; end the session when it is not. */
    useEffect(() => {
        if (!connected) return;

        let misses = 0;
        let asking = false;
        let heard: { mediaId: string | null; positionMs: number } | null = null;

        const probe = () => {
            // A hidden page is frozen or throttled on Android, and an ask it makes there would
            // time out for the page's sake rather than the TV's. It asks again on its return.
            if (asking || document.visibilityState !== "visible") return;

            const context = cast.framework.CastContext.getInstance();
            const session = context.getCurrentSession();

            if (!session) return;

            // A TV with media loaded is asked for its status. One with nothing loaded -- its
            // queue finished, or the media was stopped on the way to the session ending -- is
            // asked the same thing on the media channel: it was not asked at all, and a session
            // whose end was never passed on kept the bar a remote for good.
            const media = session.getMediaSession();

            asking = true;
            call(
                (done, fail) =>
                    media
                        ? media.getStatus(new chrome.cast.media.GetStatusRequest(), done, fail)
                        : session
                              .getSessionObj()
                              .sendMessage(
                                  MEDIA_NAMESPACE,
                                  { type: "GET_STATUS", requestId: 0 },
                                  done,
                                  fail
                              ),
                PROBE_TIMEOUT_MS
            )
                .then(() => {
                    misses = 0;
                    heard = media
                        ? {
                              mediaId: mediaIdOf(media.media),
                              positionMs: media.getEstimatedTime() * 1000,
                          }
                        : null;
                })
                .catch(() => {
                    misses += 1;

                    if (misses >= PROBE_MISSES) {
                        misses = 0;
                        lostRef.current = heard;
                        book.current = emptyBook();
                        // `false`: do not ask the TV to stop. It is not answering, and if it is
                        // only out of reach for a while it can be rejoined where it got to.
                        context.endCurrentSession(false);
                    }
                })
                .finally(() => {
                    asking = false;
                });
        };

        const timer = setInterval(probe, PROBE_EVERY_MS);

        document.addEventListener("visibilitychange", probe);

        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", probe);
        };
    }, [connected]);

    const connect = useCallback(async () => {
        try {
            await cast.framework.CastContext.getInstance().requestSession();
        } catch {
            // Closing the device picker is a rejection; it is not an error worth reporting.
        }

        return cast.framework.CastContext.getInstance().getCurrentSession() !== null;
    }, []);

    const disconnect = useCallback(() => {
        book.current = emptyBook();
        cast.framework.CastContext.getInstance().endCurrentSession(true);
    }, []);

    const play = useCallback(async (links: CastLink[], startMs: number) => {
        const session = cast.framework.CastContext.getInstance().getCurrentSession();

        if (!session) throw new Error("No cast session");

        const items = links.map((link, index) => queueItemFor(link, index === 0 ? startMs : 0));
        const request = new chrome.cast.media.QueueLoadRequest(items);

        request.startIndex = 0;
        request.repeatMode = chrome.cast.media.RepeatMode.OFF;

        await call((done, fail) => session.getSessionObj().queueLoad(request, done, fail));
        book.current.queuedIds = links.map((link) => link.mediaId);
        book.current.tasting = false;
        // A new queue: the same item may be played to the end again, and that is another view.
        book.current.finished = new Set();
    }, []);

    const append = useCallback(async (links: CastLink[]) => {
        const media = cast.framework.CastContext.getInstance()
            .getCurrentSession()
            ?.getMediaSession();

        if (!media || links.length === 0) return;

        const request = new chrome.cast.media.QueueInsertItemsRequest(
            links.map((link) => queueItemFor(link, 0))
        );

        await call((done, fail) => media.queueInsertItems(request, done, fail));
        book.current.queuedIds = [...book.current.queuedIds, ...links.map((link) => link.mediaId)];
    }, []);

    const trimAfterCurrent = useCallback(() => {
        const media = cast.framework.CastContext.getInstance()
            .getCurrentSession()
            ?.getMediaSession();

        if (!media) return;

        const items = media.items ?? [];
        const at = items.findIndex((item) => item.itemId === media.currentItemId);

        // One at a time: the batch call exists but is missing from the SDK's published types.
        for (const item of at === -1 ? [] : items.slice(at + 1)) {
            media.queueRemoveItem(
                item.itemId,
                () => undefined,
                () => undefined
            );
        }

        const current = mediaIdOf(media.media);
        const kept = current ? book.current.queuedIds.indexOf(current) : -1;

        book.current.queuedIds = kept === -1 ? [] : book.current.queuedIds.slice(0, kept + 1);
    }, []);

    const playTastes = useCallback(async (tastes: Array<{ link: CastLink; cut: TasteCut }>) => {
        const session = cast.framework.CastContext.getInstance().getCurrentSession();

        if (!session) throw new Error("No cast session");

        const request = new chrome.cast.media.QueueLoadRequest(
            tastes.map(({ link, cut }) => tasteItemFor(link, cut))
        );

        request.startIndex = 0;
        // Round and round, as the tasting goes: a phone asleep in a pocket adds nothing, and the
        // TV carries on through what it has.
        request.repeatMode = chrome.cast.media.RepeatMode.ALL;

        await call((done, fail) => session.getSessionObj().queueLoad(request, done, fail));
        book.current = {
            ...emptyBook(),
            queuedIds: tastes.map(({ link }) => link.mediaId),
            tasting: true,
        };
        // Now rather than at the TV's next report, so the page does not play on in between.
        setTv((current) => ({ ...current, tasting: true }));
    }, []);

    const appendTastes = useCallback(async (tastes: Array<{ link: CastLink; cut: TasteCut }>) => {
        const media = cast.framework.CastContext.getInstance()
            .getCurrentSession()
            ?.getMediaSession();

        if (!media || tastes.length === 0) return;

        const request = new chrome.cast.media.QueueInsertItemsRequest(
            tastes.map(({ link, cut }) => tasteItemFor(link, cut))
        );

        await call((done, fail) => media.queueInsertItems(request, done, fail));
        book.current.queuedIds = [
            ...book.current.queuedIds,
            ...tastes.map(({ link }) => link.mediaId),
        ];
    }, []);

    const stepQueue = useCallback((direction: 1 | -1) => {
        const media = cast.framework.CastContext.getInstance()
            .getCurrentSession()
            ?.getMediaSession();

        if (!media) return;

        if (direction === 1) {
            media.queueNext(
                () => undefined,
                () => undefined
            );
        } else {
            media.queuePrev(
                () => undefined,
                () => undefined
            );
        }
    }, []);

    /**
     * Another moment of the film on the TV (§14g "Judging while tasting").
     *
     * The receiver cannot change a queued item's address, so the new cut goes in straight after
     * the one playing, the queue steps onto it, and the old one is taken out. Stepping rather than
     * jumping by id: the inserted item's id is the receiver's to assign and arrives with a later
     * status, while "the next one" is already known. The book does not change -- the same film
     * holds the same place -- and the new cut is not preloaded, so the TV takes a moment.
     */
    const replaceCurrentTaste = useCallback(
        async ({ link, cut }: { link: CastLink; cut: TasteCut }) => {
            const media = cast.framework.CastContext.getInstance()
                .getCurrentSession()
                ?.getMediaSession();

            if (!media) throw new Error("No cast session");

            const playing = media.currentItemId;
            const items = media.items ?? [];
            const at = items.findIndex((item) => item.itemId === playing);
            const request = new chrome.cast.media.QueueInsertItemsRequest([
                tasteItemFor(link, cut),
            ]);
            const after = at === -1 ? undefined : items[at + 1];

            // Before whatever follows; at the end, which is straight after, when nothing does.
            if (after) request.insertBefore = after.itemId;

            await call((done, fail) => media.queueInsertItems(request, done, fail));
            await call((done, fail) => media.queueNext(done, fail));

            if (playing !== null && playing !== undefined) {
                media.queueRemoveItem(
                    playing,
                    () => undefined,
                    () => undefined
                );
            }
        },
        []
    );

    const trimPlayed = useCallback((keep: number) => {
        const media = cast.framework.CastContext.getInstance()
            .getCurrentSession()
            ?.getMediaSession();

        if (!media) return;

        // Decided from the book, in the order this tab queued them: the TV's own list may be
        // only the part of the queue around what it is playing.
        const queued = book.current.queuedIds;
        const at = queued.indexOf(mediaIdOf(media.media) ?? "");

        if (at - keep <= 0) return;

        const played = new Set(queued.slice(0, at - keep));

        // One at a time, as `trimAfterCurrent` does. An item the TV did not list stays queued
        // there, and plays again on the next lap: harmless.
        for (const item of media.items ?? []) {
            const id = mediaIdOf(item.media);

            if (id !== null && played.has(id)) {
                media.queueRemoveItem(
                    item.itemId,
                    () => undefined,
                    () => undefined
                );
            }
        }

        book.current.queuedIds = queued.slice(at - keep);
    }, []);

    const takeLostPosition = useCallback(() => {
        const lost = lostRef.current;

        lostRef.current = null;

        return lost;
    }, []);

    const togglePlay = useCallback(() => playerRef.current?.controller.playOrPause(), []);
    const toggleMute = useCallback(() => playerRef.current?.controller.muteOrUnmute(), []);
    const stopMedia = useCallback(() => playerRef.current?.controller.stop(), []);

    const seekTo = useCallback((ms: number) => {
        const remote = playerRef.current;

        if (!remote) return;

        remote.player.currentTime = ms / 1000;
        remote.controller.seek();
        // The bar moves now rather than when the TV next reports, so a tap feels like a tap.
        setTv((current) => ({ ...current, positionMs: ms }));
    }, []);

    const value = useMemo<CastValue>(
        () => ({
            // The SDK's `CastState` values, as strings: `cast` is not defined until the SDK has
            // loaded, and this runs before it has.
            available: castState !== null && castState !== "NO_DEVICES_AVAILABLE",
            connected,
            deviceName,
            tv,
            book,
            busy,
            setBusy,
            connect,
            disconnect,
            play,
            append,
            trimAfterCurrent,
            playTastes,
            appendTastes,
            stepQueue,
            replaceCurrentTaste,
            trimPlayed,
            togglePlay,
            seekTo,
            toggleMute,
            stopMedia,
            takeLostPosition,
        }),
        [
            castState,
            connected,
            deviceName,
            tv,
            busy,
            connect,
            disconnect,
            play,
            append,
            trimAfterCurrent,
            playTastes,
            appendTastes,
            stepQueue,
            replaceCurrentTaste,
            trimPlayed,
            togglePlay,
            seekTo,
            toggleMute,
            stopMedia,
            takeLostPosition,
        ]
    );

    return <CastContext.Provider value={value}>{children}</CastContext.Provider>;
};

/** The session, or null outside the provider. */
export const useCast = (): CastValue | null => useContext(CastContext);
