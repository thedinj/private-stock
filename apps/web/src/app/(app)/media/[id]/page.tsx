"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
    ActionIcon,
    AspectRatio,
    Box,
    Button,
    Center,
    Group,
    Loader,
    Kbd,
    Menu,
    Stack,
    Text,
} from "@mantine/core";
import { useDisclosure, useMediaQuery } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";

import { reviewStartMs, type ClosestFrame } from "@private-stock/core";

import { CastItemRow } from "@/components/CastItemRow";
import { LoadFailed } from "@/components/LoadFailed";
import { MediaDetailsDrawer } from "@/components/media/MediaDetailsDrawer";
import { ItemPerformers } from "@/components/faces/ItemPerformers";
import { WhoIsThis } from "@/components/faces/WhoIsThis";
import { MediaNote } from "@/components/media/MediaNote";
import { PlaybackMenu } from "@/components/media/PlaybackMenu";
import { FrameStrip } from "@/components/media/FrameStrip";
import {
    CheckGlyph,
    ClosestFrameGlyph,
    LookAlikeGlyph,
    MoreGlyph,
    NeighbourhoodGlyph,
    SomebodyGlyph,
    TrashGlyph,
} from "@/components/media/Glyph";
import { DwellChoice } from "@/components/media/DwellChoice";
import { ItemMenu } from "@/components/media/ItemMenu";
import { HeaderPlace } from "@/components/shell/HeaderPlace";
import { StageFrame } from "@/components/stage/StageFrame";
import { StageTitle } from "@/components/stage/StageTitle";
import { useClosestFrame } from "@/lib/useClosestFrame";
import { SectionLabel } from "@/components/media/SectionLabel";
import { isGrand } from "@/components/media/StageFlash";
import { ClipBar } from "@/components/media/ClipBar";
import { ClipStrip } from "@/components/media/ClipStrip";
import { StageAsk } from "@/components/stage/StageAsk";
import { captionNames } from "@/components/stage/StageCaption";
import { AddToPlaylist } from "@/components/playlist/AddToPlaylist";
import { Neighbourhood, type NeighbourhoodCentre } from "@/components/media/Neighbourhood";
import { useCreateClip } from "@/lib/api/reels";
import { useCaptureFrame } from "@/lib/api/frames";
import { stageWorkInterval } from "@/lib/api/processing";
import { RatingControl } from "@/components/RatingControl";
import { TagEditor } from "@/components/TagEditor";
import { TranscodeNotice } from "@/components/TranscodeNotice";
import { TrashConfirm } from "@/components/TrashConfirm";
import { QuickTag, type QuickTagField } from "@/components/media/QuickTag";
import { TagKindGlyph } from "@/components/tags/TagKindGlyph";
import { StillStage } from "@/components/media/StillStage";
import { ViewerKeysHelp } from "@/components/media/ViewerKeysHelp";
import { ViewerBookmark } from "@/components/media/ViewerBookmark";
import { VideoPlayer } from "@/components/VideoPlayer";
import { useAuth } from "@/lib/api/AuthProvider";
import { api } from "@/lib/api/client";
import { BACKGROUND } from "@/lib/api/background";
import { mediaDetailQuery } from "@/lib/api/media";
import { DEFAULT_VIEW, viewToParams } from "@/lib/libraryQuery";
import { itemHref } from "@/lib/lookMoment";
import {
    readLastReviewPass,
    rememberReviewPass,
    resolveReviewPass,
    reviewParam,
    withReview,
} from "@/lib/reviewMode";
import {
    readCarried,
    pathOf,
    readReturn,
    rememberCarried,
    rememberDetour,
    rememberReturnTo,
    type Carried,
    returnAtPage,
    returnLabel,
} from "@/lib/returnTo";
import { walksShowcaseSet } from "@/lib/showcase/set";
import { leaveViewer } from "@/lib/viewerReturn";
import { openingPicture } from "@/lib/openItem";
import { morphOutOfStage } from "@/lib/viewTransitions";
import { useViewerSequence } from "@/lib/useViewerSequence";
import { castBlocked } from "@/lib/cast/castBlocked";
import { useCast } from "@/lib/cast/CastProvider";
import { useCastItem } from "@/lib/cast/useCastItem";
import { parseAtParam, resumeTarget, visitPosition } from "@/lib/resumePoint";
import { actionKeys, type ViewerField } from "@/lib/viewerKeys";
import { useWarmIntent } from "@/lib/warmMonitor";
import { useStageFlash } from "@/lib/stage/useStageFlash";
import { leavesPage, useStageKeys } from "@/lib/stage/useStageKeys";
import { useStageOpinion } from "@/lib/stage/useStageOpinion";
import { getActiveDomain, roomRuns } from "@/lib/activeDomain";
import type { PlaybackFailure } from "@/lib/playbackFailure";
import { useAtEnd, usePlaybackPref, useDwellSeconds } from "@/lib/playbackPrefs";
import { useFitsFollowsScreen } from "@/lib/privateScreening";
import { dwellMs, stageMode, stillSource } from "@/lib/stageDwell";
import { ratingFromNumpad, ratingWhilePending, useUserMedia } from "@/lib/api/userMedia";
import { useReviewPasses, useSetReviewMark } from "@/lib/api/reviewPasses";
import { NameReviewPass } from "@/components/media/NameReviewPass";
import { ReviewControl } from "@/components/media/ReviewControl";
import { TOUCH_TARGET } from "@/theme";

import classes from "@/components/media/PlayerStage.module.scss";

/**
 * Playback (§14).
 *
 * The film, its name, how you feel about it, and one way in. That is the whole page.
 *
 * It used to say considerably more, all of it above the fold: four metadata badges of equal
 * weight, the relative path, a divider and the tag editor, before you had decided whether you
 * wanted any of it. None of that was wrong, and none of it was cut — it moved into the
 * details drawer, where it can be thorough without talking over the thing you came to watch.
 */

const InfoIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        aria-hidden
        focusable="false"
    >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 7.6v.1" />
    </svg>
);

const MediaPage: React.FC<{ params: Promise<{ id: string }> }> = ({ params }) => {
    const { id } = use(params);
    const router = useRouter();
    const [detailsOpen, details] = useDisclosure(false);

    /**
     * Where "back" goes.
     *
     * Read once, on mount, rather than on every render: it is a fact about how this page was
     * arrived at, and nothing outside the viewer may change it under them while they are
     * looking. `useState` with an initialiser reads it after hydration, so the server and the
     * client render the same thing.
     *
     * The one change is the viewer's own: a set filtered to "Fits screen" put behind the video
     * on screen again when the screen is turned (§14h). The item is then carried -- it stands
     * before the new set's top, so Next is its first item.
     */
    const [returnTo, setReturnTo] = useState<string | null>(() =>
        typeof window === "undefined" ? null : readReturn()
    );
    const [carried, setCarried] = useState<Carried | null>(() =>
        typeof window === "undefined" ? null : readCarried(returnTo)
    );
    const carry = useCallback((href: string, itemId: string) => {
        rememberCarried(href, itemId);
        setReturnTo(href);
        setCarried({ itemId, afterId: null });
    }, []);

    /** While casting, the set is held a page ahead, for the TV's queue (§11). */
    const casting = useCast()?.connected ?? false;
    const sequence = useViewerSequence(returnTo, id, carried, casting);
    /** `ViewerBookmark`'s toggle, for the `b` key; null where the set keeps no bookmark. */
    const bookmarkToggle = useRef<(() => void) | null>(null);

    /**
     * A moment the address names, `?at=<ms>` — how the Captures page opens a video where a
     * still was taken (§14b).
     *
     * Read reactively rather than once: stepping to the next item replaces the address in place,
     * without `at`, and that item must open at its own resume point, not at this one's moment.
     */
    const searchParams = useSearchParams();
    const startAtMs = parseAtParam(searchParams.get("at"));

    /**
     * Review mode (§14d "Reviewing recordings for a reel"), in any room: the next item waits for
     * `d` instead of rolling on, and each opens where the room looks first -- the tail in the
     * Game Room, the start elsewhere. On the address, so `go` carries it through the set and a
     * reload keeps it; nothing about which items are in the set changes.
     *
     * It is for a pass: `?review=<passId>` is what `d` marks for. `review=1` -- Play ▸ Review,
     * Shift+D, old addresses -- is the pass last used in this room, resolved once the passes are
     * known and written back into the address. With no pass at all, the page asks for a name.
     */
    const reviewAsked = reviewParam(searchParams);
    const reviewing = reviewAsked !== null;
    const reviewingRef = useRef(reviewing);
    reviewingRef.current = reviewing;
    const passes = useReviewPasses().data?.passes;
    const reviewPass =
        reviewAsked !== null && passes
            ? resolveReviewPass(reviewAsked, passes, readLastReviewPass())
            : null;
    /** What `go` carries to the next item: the resolved pass, or what was asked until then. */
    const reviewCarry = reviewPass?.id ?? reviewAsked ?? false;
    const reviewCarryRef = useRef<string | false>(reviewCarry);
    reviewCarryRef.current = reviewCarry;
    const reviewPassRef = useRef(reviewPass);
    reviewPassRef.current = reviewPass;
    /** Naming a new pass: asked for from the menu, or because the mode has none to use. */
    const [namingPass, setNamingPass] = useState(false);
    const needsPass = reviewing && passes !== undefined && passes.length === 0;

    // The address says which pass, so a reload and the next item keep it, and this device
    // remembers it for the next Shift+D here.
    useEffect(() => {
        if (!reviewPass) return;

        rememberReviewPass(reviewPass.id);

        if (reviewAsked !== reviewPass.id) {
            router.replace(
                withReview(window.location.pathname + window.location.search, reviewPass.id)
            );
        }
    }, [reviewAsked, reviewPass, router]);

    const stageRef = useRef<HTMLDivElement>(null);

    /**
     * The playhead, read only when the capture button is pressed (§13).
     *
     * A ref rather than state: the position changes four times a second and nothing on this
     * page displays it, so holding it in state would re-render a page containing a video
     * player for a value nobody is looking at.
     */
    const positionRef = useRef(0);
    /** The element playing, for "Who is this?" to draw the frame it stopped on (§5f). */
    const elementRef = useRef<HTMLVideoElement | null>(null);

    /**
     * Whether the last press produced something, for a moment.
     *
     * The strip that shows the result lives behind the Details button, so without this the
     * button would do its work and look like it had done nothing.
     */
    /**
     * Whether the enlarged view has the keyboard.
     *
     * The player's key handler is bound to the document so that space works the moment the
     * page opens, which means it also hears keys aimed at anything opened over it.
     */
    const [lightboxOpen, setLightboxOpen] = useState(false);
    /** "Who is this?" open (§5f): it takes the keys as the enlarged frame view does. */
    const [whoIsThisOpen, setWhoIsThisOpen] = useState(false);
    /** A view over the page that owns the keys while it is open. */
    /**
     * The neighbourhood (§5e): where it was opened from while it is open, and whether the film
     * was playing then, so closing it carries on. It takes the keys as the frame view does.
     */
    const [neighbourhoodFrom, setNeighbourhoodFrom] = useState<NeighbourhoodCentre | null>(null);
    const resumeAfterNeighbourhood = useRef(false);
    /**
     * The tag box over the picture (§14 "Hotkeys", `QuickTag`): which one is open, and whether the
     * film was playing when it opened, so closing it carries on. It takes the keys while it is up.
     */
    const [quickField, setQuickField] = useState<QuickTagField | null>(null);
    const resumeAfterQuickTag = useRef(false);
    const overlayOpen =
        lightboxOpen || whoIsThisOpen || neighbourhoodFrom !== null || quickField !== null;

    /** This item is on a TV, for the key handler, which is above what knows. */
    const castingRef = useRef(false);

    const openQuickTag = useCallback((field: QuickTagField) => {
        const element = elementRef.current;

        resumeAfterQuickTag.current = element !== null && !element.paused;
        element?.pause();
        setQuickField(field);
    }, []);
    const closeQuickTag = useCallback(() => {
        setQuickField(null);
        if (resumeAfterQuickTag.current) void elementRef.current?.play().catch(() => {});
        resumeAfterQuickTag.current = false;
    }, []);

    /**
     * Whether the trash confirmation has the keyboard -- for the same reason as the lightbox.
     *
     * One dialog for the three ways in (the icon by the title, `Delete`, the drawer's button),
     * owned here so the key can open it. While it is up, space and Enter belong to its buttons;
     * a space that also paused the film would be two answers to one keystroke.
     */
    const [trashOpen, trashDialog] = useDisclosure(false);
    const { hasScope } = useAuth();

    /** The key map, opened with `?`: a dialog, so it has the keys while it is up. */
    const [helpOpen, { open: openHelp, close: closeHelp }] = useDisclosure(false);

    /**
     * Into one of the fields under the stage, from the keyboard (§14 "Hotkeys").
     *
     * By `data-viewer-field` rather than a ref threaded through the facet sections, which are
     * three components deep and drawn in two places. Out of full screen first, since the field
     * is not in it, and with the Details drawer closed, whose focus trap would take the focus
     * straight back -- after the drawer's own return of focus, which runs 10ms after it closes.
     * Scrolled to the middle of the window: the box's suggestions open below it.
     */
    const { close: closeDetails } = details;
    const detailsOpenRef = useRef(detailsOpen);
    detailsOpenRef.current = detailsOpen;

    const jumpToField = useCallback(
        (field: ViewerField) => {
            const focus = () => {
                const target = document.querySelector<HTMLElement>(
                    `[data-viewer-field="${field}"]`
                );

                if (!target) return;
                target.scrollIntoView({ block: "center", behavior: "smooth" });
                target.focus({ preventScroll: true });
            };
            const afterDrawer = () => {
                if (!detailsOpenRef.current) {
                    focus();
                    return;
                }

                closeDetails();
                window.setTimeout(focus, 50);
            };

            if (document.fullscreenElement) {
                void document.exitFullscreen().then(afterDrawer, afterDrawer);
            } else {
                afterDrawer();
            }
        },
        [closeDetails]
    );

    /**
     * Why the player gave up on this item after claiming it could play it, or null.
     *
     * The still's own decode failure belongs to `StillStage`, which is also where the reset per
     * arrival now lives — this was a `stillFailed` flag on the page with no reset at all, so one
     * undecodable photograph made every later photograph in the set claim to be broken. The page
     * instance survives a step to the next item (§8b), and anything latched here has to say so.
     */
    const [playerFailed, setPlayerFailed] = useState<PlaybackFailure | null>(null);

    useEffect(() => setPlayerFailed(null), [id]);

    /** Filled by the player, so a frame can send the playhead back to where it was taken. */
    const seekRef = useRef<((ms: number) => void) | null>(null);

    /**
     * Bring the player on screen. A moment is chosen from below it -- the frame strip, the
     * details drawer -- and moving a playhead nobody can see looks like nothing happened.
     * A player wholly in view is left alone; otherwise its top goes under the header. Not
     * `block: "nearest"`, which aligns the bottom edge of a player taller than the window and
     * leaves the top of the picture cut off.
     */
    const showStage = useCallback((behavior: ScrollBehavior) => {
        const stage = stageRef.current;
        if (!stage) return;

        const { top, bottom } = stage.getBoundingClientRect();
        const headerClear = parseFloat(getComputedStyle(stage).scrollMarginTop) || 0;

        if (top >= headerClear && bottom <= window.innerHeight) return;

        stage.scrollIntoView({ block: "start", behavior });
    }, []);

    const seekAndShow = useCallback(
        (atMs: number) => {
            seekRef.current?.(atMs);
            showStage("smooth");
        },
        [showStage]
    );

    /**
     * The span being marked, and the span being previewed (§14d).
     *
     * The selection lives here rather than in the player because a saved clip is a row about the
     * item, not a fact about playback — the same split the capture button already uses. The
     * player reports where the playhead was when a key was pressed and knows nothing else.
     *
     * `]` before `[` is ignored rather than swapping the two silently: the keys are next to each
     * other and a press in the wrong order is far more often a slip than an intention.
     */
    const [selection, setSelection] = useState<{ startMs: number; endMs: number | null } | null>(
        null
    );
    const [preview, setPreview] = useState<{
        startMs: number;
        endMs: number;
        speed: number | null;
        token: number;
    } | null>(null);

    /**
     * Both belong to the item they were made on, and are dropped on the way to the next one.
     *
     * During render rather than in an effect: the player's span effect runs before the page's
     * effects, and a clip preview still standing when n was pressed was handed to the next item's
     * element as an arrival -- seeking it to the old clip's in point and playing it, whatever
     * "Play on open" said. A marked in point carried over would put one file's timecode on
     * another file's clip.
     */
    const [spansOf, setSpansOf] = useState(id);

    if (spansOf !== id) {
        setSpansOf(id);
        setSelection(null);
        setPreview(null);
    }

    const createClip = useCreateClip(() => setSelection(null));

    /**
     * Watch one span, and watch it again if asked again.
     *
     * The token is what makes the second press work: the player keys an arrival on the span it
     * was handed, and asking for the clip that has just finished is the same timecodes twice.
     *
     * No seek here any more. The player seeks on arrival — waiting for metadata if it has to —
     * and doing it from both places raced, because this one fired whether or not the element had
     * loaded anything yet.
     */
    const previewToken = useRef(0);

    const playSpan = (span: { startMs: number; endMs: number; speed: number | null }) => {
        previewToken.current += 1;
        setPreview({ ...span, token: previewToken.current });
    };

    const capture = useCaptureFrame(id);

    const [autoplayOnOpen, setAutoplayOnOpen] = usePlaybackPref("autoplayOnOpen");
    const [atEnd, setAtEnd] = useAtEnd();
    const autoplayNext = atEnd === "next";
    const repeat = atEnd === "repeat";
    /** Rolling on to the next item: the switch, except in review mode, where `d` moves on. */
    const rollOn = autoplayNext && !reviewing;
    const [dwellSeconds, setDwellSeconds] = useDwellSeconds();

    /**
     * Moving to another item keeps the set.
     *
     * `replace` rather than `push`: stepping through forty items would otherwise stack forty
     * history entries, and the back button -- which is what the back link uses to return you
     * to the grid, scrolled where you left it -- would have to be pressed forty times to get
     * out. Replacing keeps "back" meaning "back to the library".
     */
    const sequenceRef = useRef(sequence);

    sequenceRef.current = sequence;

    /**
     * The recorded address moves with you.
     *
     * Step past the last item of a page and the next item is on the page after. The address
     * is what the next item page reads its set from, and what "back" returns to, so it is
     * rewritten to that page before going: otherwise the new item is looked for on the old
     * page, is not there, and the viewer loses its place — no next, nothing warmed — while
     * "back" returns to a page you left long ago (§14b).
     */
    const go = useCallback(
        (target: string | null) => {
            if (!target) return;

            const { page, pageOf, momentOf } = sequenceRef.current;
            const targetPage = pageOf(target);
            // Through a look's set, each item opens where it matched, as its tile does (§5e).
            const matchedAt = momentOf(target);

            if (returnTo && page !== null && targetPage !== null && targetPage !== page) {
                rememberReturnTo(returnAtPage(returnTo, targetPage));
            }

            router.replace(withReview(itemHref(target, matchedAt), reviewCarryRef.current));
        },
        [router, returnTo]
    );

    /**
     * Out of an item that has just gone to the bin.
     *
     * On to the next item in the set, as if it had finished, because deleting is most often
     * weeding and the next candidate is what you want to look at. With no next, back to wherever
     * the back link leads — Home was always the destination, which threw away the grid or
     * playlist being weeded. Read from the ref: the sequence is the one from before the delete,
     * which is the one that still knows what came after this item.
     *
     * Past anything that went with it. Copies of an item tend to sit side by side -- same name,
     * same date -- so the next item in the set is often a copy just trashed with this one
     * (§10d), and stepping onto it would open an item that is no longer there.
     */
    const afterDelete = useCallback(
        (trashed: string[]) => {
            const { nextId, upcomingIds, page } = sequenceRef.current;
            const gone = new Set(trashed);
            const onward = [nextId, ...upcomingIds].find(
                (candidate): candidate is string => !!candidate && !gone.has(candidate)
            );

            if (onward) {
                go(onward);
            } else if (returnTo) {
                leaveViewer(returnTo, id, page, router);
            } else {
                // `replace`, so the browser's own back button does not land on the deleted item.
                router.replace("/");
            }
        },
        [go, id, returnTo, router]
    );

    const {
        data,
        isLoading,
        error,
        refetch: refetchItem,
    } = useQuery({
        // The same entry a pressed tile warmed (`lib/openItem.ts`), so arriving from one is
        // normally a cache hit.
        ...mediaDetailQuery(id),
        // Only while a stage is on its way, so a result asked for from the drawer turns up
        // without a reload. Structural sharing keeps every unchanged field the same object,
        // so the player is not disturbed by a poll that changed nothing it reads.
        refetchInterval: stageWorkInterval,
    });

    /** "Fits screen", as the screen is turned (§14h): only for the video on screen. */
    useFitsFollowsScreen({
        returnTo,
        item: data && data.id === id && data.kind === "video" ? data : null,
        carry,
    });

    /**
     * Arriving at a named moment (`?at=`, from the Captures page) shows the player too. Keyed
     * on whether the item has loaded rather than on the item, so a poll does not scroll the
     * page back while somebody is reading below.
     */
    const loaded = data !== undefined;

    useEffect(() => {
        if (loaded && startAtMs !== null) showStage("instant");
    }, [loaded, id, startAtMs, showStage]);

    /**
     * This viewer's opinion, without reaching for the mouse (§6).
     *
     * The cascade is the hook's, shared with the stars: a rating is a membership test as
     * well as a property, so the same set of caches has to move whichever control set it.
     */
    const flashControl = useStageFlash(id);
    const { flash, show: showFlash } = flashControl;
    const saveOpinion = useUserMedia(id);
    const setOpinion = useStageOpinion(saveOpinion, flashControl);
    /** What was just asked for, shown until it is stored. */
    const pendingOpinion = saveOpinion.isPending ? saveOpinion.variables : undefined;

    /**
     * The next item, fetched while you are still watching this one (§8b).
     *
     * Three things used to happen in series after pressing next, none of them video: the
     * route's payload, this page blanking to a loader, and then these details. Under the same
     * key the next page will read, so arriving there is a cache hit and the player mounts
     * without a gap.
     *
     * It is also what says whether the *bytes* are worth warming. `directPlay` is not on a list
     * item — only on the details — so this query is both halves of the answer: it removes a
     * round trip, and it is the only thing that knows whether the file the browser is about to
     * download is one the browser can play (§8).
     *
     * Read-ahead, so `BACKGROUND`: nobody is waiting on the next item while looking at this one,
     * and without it the header's rail lit after every open (§14, "Waiting").
     */
    const nextDetail = useQuery({
        ...mediaDetailQuery(sequence.nextId ?? ""),
        enabled: sequence.nextId !== null,
        staleTime: 60_000,
        meta: BACKGROUND,
    });

    /**
     * The route's own payload, which no `<Link>` is here to warm.
     *
     * Stepping through a set is `router.replace`, so nothing prefetches the way a link in the
     * sidebar would. Both directions: going back through a set is as ordinary as going on, and
     * a route payload is a few kilobytes either way.
     */
    useEffect(() => {
        for (const target of [sequence.nextId, sequence.previousId]) {
            if (target) router.prefetch(`/media/${target}`);
        }
    }, [router, sequence.nextId, sequence.previousId]);

    /**
     * What the stage should be fetching in the background, in whichever form it will be shown.
     *
     * This used to be "the next item if it is a direct-playable video, otherwise nothing", on the
     * grounds that warming an image is a cover the grid already has. True of a *tile* and false of
     * the stage: a photograph here is the original file, and it is the one thing on this page that
     * can take four seconds to arrive off a NAS. So both are warmed now — the file for a picture,
     * the cover for a film awaiting conversion — and warming a pending transcode is still refused,
     * because that would download an original nothing can decode (§8b).
     *
     * Each stage has the last word: both refuse on a phone and on a metered connection.
     */
    const nextMode = nextDetail.data ? stageMode(nextDetail.data) : null;

    const warmableVideo = nextMode === "player" ? (sequence.nextId ?? null) : null;

    const warmableStill =
        nextMode === "still" && nextDetail.data ? stillSource(nextDetail.data) : null;

    /**
     * Which stage this item gets, and for how long (§14b).
     *
     * Every video is offered to the player, including one `assessPlayback` expects this browser
     * to refuse (§8): that verdict is one answer for every device, and the one in somebody's hand
     * often does better -- HEVC decodes on most recent phones and GPUs. A refusal is
     * `playerFailed`, and the stage falls back to the cover with the notice saying why, which is
     * also what keeps a rolling show moving: it used to mount a player for such a file, get an
     * error and leave an empty stage, and the fallback is what lets trying be safe.
     */
    const mode = data?.kind === "video" && !playerFailed ? "player" : "still";

    /**
     * Why nothing is being warmed, when nothing is, for the admin's warming overlay (§8b,
     * "Seeing it work"). The stages only know that they were offered nothing; this page knows
     * why. Inert unless the overlay is on.
     */
    const stageName = (stage: "player" | "still") => (stage === "player" ? "a video" : "a still");
    const warmNote =
        sequence.nextId === null
            ? returnTo === null
                ? "opened outside a set, so nothing comes next"
                : "end of the set"
            : nextMode === null
              ? "the next item's details are still loading"
              : nextMode !== mode
                ? `next is ${stageName(nextMode)} and this is ${stageName(mode)}; the viewer does not warm across stages`
                : null;

    useWarmIntent(warmNote === null ? null : { nextId: sequence.nextId, note: warmNote });

    /** A phone: the actions go icon-only and the set's controls stand 44px (CLAUDE.md). */
    const narrow = useMediaQuery("(max-width: 48em)") ?? false;

    /**
     * Whether "Hold each picture" can apply here (§14b).
     *
     * It used to be offered always, including across a set of nothing but films, where it
     * governs nothing. It applies when a still is on the stage, when the next item will be one
     * (its details are already fetched, and `stageMode` knows about films awaiting a rendition),
     * or when a photograph is anywhere in the loaded stretch ahead. A film further on that cannot
     * play is not predictable from a list row -- but it becomes a still the moment it arrives,
     * and the control appears then, and in the still's own bar.
     */
    const dwellApplies =
        mode === "still" ||
        nextMode === "still" ||
        sequence.upcoming.some((item) => item.kind === "image");

    const hold = dwellMs({
        mode,
        autoplayNext: rollOn,
        hasNext: sequence.nextId !== null,
        seconds: dwellSeconds,
    });

    /**
     * A picture's time is up.
     *
     * **A photograph that was looked at for its whole dwell counts as watched; a cover standing
     * in for a film does not.** The whole of a photograph is on screen for the whole time, which
     * is the same claim §14b's `min(30s, 90% of duration)` makes about a short video — and without
     * it "unwatched only" over a library of pictures is a filter that can never change. A
     * thumbnail of an unconverted film is not the film, so that path records nothing.
     *
     * Only on an *elapsed* dwell: never on arrival, never on pressing Next early, and never while
     * the tab was hidden, because the clock does not run then. "Opened at all" was rejected once
     * and does not come back through a side door. Nothing is invalidated, as with every other
     * progress write — the badge catches up on the next list fetch.
     */
    const onDwellEnded = useCallback(() => {
        if (data?.kind === "image") {
            void api(`/api/media/${data.id}/progress`, {
                method: "PUT",
                body: JSON.stringify({ finished: true, watched: true }),
            }).catch(() => {
                // A record of having looked at something is a convenience; failing to store it
                // must not stop the show.
            });
        }

        go(sequence.nextId);
    }, [data?.kind, data?.id, go, sequence.nextId]);

    /**
     * What is stored right now, for the toggle, without re-binding the handler on every
     * keystroke. `data` changes identity on each refetch, and a listener that is removed and
     * re-added between a keydown and its repeat drops keys.
     */
    const ratingRef = useRef<number | null>(null);
    const favoriteRef = useRef(false);

    /**
     * What the stars and the heart show: a press still in flight, otherwise what is stored.
     *
     * The keys and the controls both read these rather than the stored values, so pressing 4
     * twice before the first has landed clears the rating -- which is what the stars on screen
     * said the second press would do. The rating needs the helper because clearing sends null
     * (see there).
     */
    const shownRating = ratingWhilePending(data?.rating ?? null, pendingOpinion);
    const shownFavorite = pendingOpinion?.favorite ?? data?.favorite ?? false;
    ratingRef.current = shownRating;
    favoriteRef.current = shownFavorite;

    /**
     * What `Delete` can do here: open the confirmation, explain why it cannot, or nothing.
     *
     * Nothing at all without the `delete` scope, as the icon is absent then (§18.1) -- the key is
     * not one that viewer was ever told about. With the scope and a read-only root it says so
     * over the picture: the key is documented, and one that silently does nothing looks broken.
     */
    const trashRef = useRef<"allowed" | "readOnly" | null>(null);
    const trashable = !data || !hasScope("delete") ? null : data.deletable ? "allowed" : "readOnly";
    trashRef.current = trashable;

    /**
     * Into review mode or out of it, on this item: `true` is the pass last used here, a pass
     * id that one, `false` off. Into it jumps to where review opens here -- the tail, or before
     * the first face -- since the item is already open and its opening point has passed; out
     * of it, or switching pass, leaves the playhead alone.
     */
    const setReviewMode = useCallback(
        (review: boolean | string) => {
            const entering = review !== false && !reviewingRef.current;

            if (typeof review === "string") rememberReviewPass(review);

            router.replace(withReview(window.location.pathname + window.location.search, review));

            const start =
                entering && data
                    ? reviewStartMs(getActiveDomain(), data.durationMs, data.firstFaceMs)
                    : null;

            if (start !== null) seekRef.current?.(start);
        },
        [router, data]
    );
    const toggleReviewMode = useCallback(
        () => setReviewMode(!reviewingRef.current),
        [setReviewMode]
    );

    /**
     * Done with this one for the pass, and on to the next (§14d "Reviewing recordings for a
     * reel"). Only in review mode: outside it `d` does nothing, so a stray press marks nothing.
     *
     * The next id is read before the write: inside "Not yet reviewed for" the item leaves the
     * set as soon as the mark lands. Nothing waits for the answer, because a pass over a backlog
     * is hundreds of these in a row -- but a failure is said over whatever is on screen by then,
     * in words that name the item before, so a mark that never landed is not silently lost.
     *
     * Pressing it on an item already marked just moves on; taking the mark back is its chip. At
     * the end of the set it says so rather than doing nothing visible.
     */
    const { mutate: saveMark } = useSetReviewMark();
    const reviewAndNext = useCallback(() => {
        const pass = reviewPassRef.current;

        if (!pass) {
            // In the mode with nothing to mark for yet: the passes are loading, or there are
            // none -- in which case the naming prompt is already up.
            return;
        }

        const nextId = sequence.nextId;

        saveMark(
            { mediaId: id, passId: pass.id, reviewed: true },
            {
                onError: () => {
                    showFlash({
                        state: "failed",
                        subject: "refused",
                        text: nextId
                            ? `Could not mark the last item reviewed for ${pass.name}.`
                            : `Could not mark this reviewed for ${pass.name}.`,
                    });
                },
            }
        );

        if (nextId) {
            go(nextId);
        } else {
            showFlash({
                state: "saved",
                subject: "note",
                text: `Reviewed for ${pass.name}. That was the last one.`,
            });
        }
    }, [go, id, saveMark, sequence.nextId, showFlash]);

    /**
     * Out of the viewer, the way the link above the stage goes: back to the set it came from,
     * the stage shrinking into its tile, or Home when it came from nowhere. Escape's last step.
     */
    const backOut = useCallback(() => {
        if (returnTo) {
            morphOutOfStage(id, () => leaveViewer(returnTo, id, sequenceRef.current.page, router));
        } else {
            router.push("/");
        }
    }, [id, returnTo, router]);

    /**
     * The page's keys (§14 "Hotkeys"): the ones about the item and its set, where the stage has the
     * ones about playing it. `n` and `p` walk the set because the arrows seek.
     *
     * Off while anything over the page has the keyboard. The confirmation's Enter and Escape are
     * its own, and `n` must not walk the set out from under a dialog about this item, or a search
     * being compared.
     */
    useStageKeys(
        "viewer",
        {
            help: openHelp,
            next: () => go(sequence.nextId),
            previous: () => go(sequence.previousId),
            anyTag: () => openQuickTag("any"),
            /**
             * One layer a press (§14 "Hotkeys"): a marked clip is dropped first -- the clip bar's
             * Clear, from the keyboard -- and only with nothing left does Escape leave the page.
             * A field has already had its own, being typed in.
             */
            close: (press, event) => {
                if (selection === null) return leavesPage(backOut)(press, event);

                setSelection(null);
            },
            reviewMode: toggleReviewMode,
            // d for done (§14d): in review mode only, and nothing at all outside it.
            review: () => {
                if (!reviewingRef.current) return false;

                reviewAndNext();
            },
            // Here rather than in the player: a rating is a fact about the item, so it works on a
            // photograph. A rating already given is kept (`ratingFromNumpad`).
            rate: (press) => setOpinion({ rating: ratingFromNumpad(Number(press.slice(-1))) }),
            favourite: () => setOpinion({ favorite: !favoriteRef.current }),
            // Where the set keeps one (§14c "A bookmark").
            bookmark: () => {
                if (!bookmarkToggle.current) return false;

                bookmarkToggle.current();
            },
            // Then Enter to confirm (§14b).
            trash: () => {
                if (trashRef.current === "allowed") {
                    trashDialog.open();
                } else if (trashRef.current === "readOnly") {
                    showFlash({
                        state: "failed",
                        subject: "refused",
                        text: "This library is read-only.",
                    });
                }
            },
        },
        !overlayOpen && !trashOpen && !helpOpen && !namingPass && !needsPass,
        /**
         * Straight into a field: w who, o origin, t tag (Shift for the private box), r remark --
         * by what the field is, not the room's word for it. In full screen, where the boxes under
         * the stage are not drawn, a tag's key opens its box over the picture instead of leaving
         * (`QuickTag`) -- and while casting, when every frame of the film stands between here and
         * those boxes (§11).
         */
        (field) => {
            if (field !== "note" && (document.fullscreenElement || castingRef.current)) {
                openQuickTag(field);
            } else {
                jumpToField(field);
            }
        }
    );

    /**
     * Casting this item to a TV, and following the TV when its queue moves on (§11).
     *
     * Above the loading return because it is a hook; it waits for the details only to know
     * whether the item can be cast. "Play the next one" is what turns a cast into a queue on the
     * TV, the same consent it is for playing on here.
     */
    const castControl = useCastItem({
        mediaId: id,
        blocked: castBlocked(data?.playbackSource),
        upcomingIds: sequence.castAheadIds,
        autoplayNext: rollOn,
        follow: go,
    });

    castingRef.current = castControl?.active ?? false;

    /** Captures, as pins on the frames the TV is moved by while casting. */
    const captureMarks = useMemo(
        () =>
            (data?.frames ?? []).flatMap((frame) =>
                frame.kind === "capture" && frame.atMs !== null ? [frame.atMs] : []
            ),
        [data?.frames]
    );
    /** The Frames section, folded while casting until it is asked for. */
    const [framesOpen, setFramesOpen] = useState(false);

    /** Opens "Who is this?" (§5f), whose own dialog is under the Find menu's reach. */
    const whoIsThisRef = useRef<(() => void) | null>(null);

    /**
     * "Closest frame" (§5e "The jump and the neighbourhood"): on to the best match, keeping the
     * set you came from. The item jumped to is not in it, so it stands just after the item the
     * jumps started from -- Previous goes back there, Next carries on with the set. Replaced, as
     * stepping is, so the back link still means the grid.
     */
    const jumpTo = (target: NonNullable<ClosestFrame["match"]>) => {
        const from = carried?.itemId === id && carried.afterId !== null ? carried.afterId : id;

        if (returnTo) {
            rememberDetour(returnTo, target.id, from);
            setCarried({ itemId: target.id, afterId: from });
        }

        router.replace(withReview(itemHref(target.id, target.atMs), reviewCarryRef.current));
    };
    const closest = useClosestFrame({
        mediaId: id,
        positionRef,
        onJump: jumpTo,
        onNothing: (text) => showFlash({ state: "failed", subject: "refused", text }),
    });

    /**
     * The way back, where you are in the set, and how the page plays (§14b "The viewer's layout"):
     * in the header, so the picture is the first thing on the page.
     *
     * Back to *where you were*, not to the front door: opening an item is a detour from one page
     * of one filter, scrolled to one place, and `backOut` restores all three. An item opened from
     * a shared link has nothing to restore, and Home is the honest destination.
     *
     * The position is hidden rather than approximated while the count is in flight, and there is
     * none without a set (§20).
     */
    const headerPlace = (
        <HeaderPlace
            back={
                returnTo
                    ? {
                          label: returnLabel(returnTo),
                          href: returnTo,
                          onBack: backOut,
                          returning: true,
                      }
                    : { label: "Home", href: "/", returning: false }
            }
            position={
                sequence.position === null
                    ? null
                    : `${sequence.position.toLocaleString()}${
                          sequence.total === null ? "" : ` of ${sequence.total.toLocaleString()}`
                      }`
            }
        >
            <ViewerBookmark
                returnTo={returnTo}
                mediaId={id}
                narrow={narrow}
                toggleRef={bookmarkToggle}
            />

            {/* One menu, rather than a row of switches: they are set once and left, and every one
                is always present, so none of them moves between a film and a picture. */}
            <PlaybackMenu
                narrow={narrow}
                playOnOpen={{ checked: autoplayOnOpen, onChange: setAutoplayOnOpen }}
                atEnd={{
                    value: atEnd,
                    onChange: setAtEnd,
                    description:
                        atEnd === "next"
                            ? "The next film plays when this one ends; a picture moves on after its hold"
                            : atEnd === "repeat"
                              ? "A film starts again from the beginning"
                              : "Playing stops at the end",
                }}
            >
                {/* Only where it can apply -- see `dwellApplies`. Present and disabled while the
                    show is off, so the number is discoverable before it is needed. */}
                {dwellApplies && (
                    <DwellChoice
                        value={dwellSeconds}
                        onChange={setDwellSeconds}
                        disabled={!autoplayNext}
                    />
                )}
            </PlaybackMenu>
        </HeaderPlace>
    );

    /**
     * The item's picture at once, while its details are still on their way (§14, "Waiting").
     *
     * Opening an item waits for the details before navigating, so this is only seen when that
     * wait ran out -- a slow NAS, a cold disk. The picture is the one the tile was showing, so it
     * is already in the browser's cache; it stands where the stage will be, lit at the edge the
     * way the pressed tile was, and gives a morph somewhere to land. Without one (a shared link,
     * a new tab) there is nothing to show yet but the loader.
     */
    if (isLoading) {
        const picture = openingPicture(id);

        return (
            <Stack gap="lg">
                {picture ? (
                    <StageFrame opening>
                        <AspectRatio ratio={16 / 9} className={classes.standIn}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={picture} alt="" className={classes.standInPicture} />
                        </AspectRatio>
                    </StageFrame>
                ) : (
                    <Center h={320}>
                        <Loader color="brass" />
                    </Center>
                )}
                {headerPlace}
            </Stack>
        );
    }

    /**
     * Why it did not load, and a way to ask again.
     *
     * "This item could not be loaded" covered a dead NAS, a deleted item and a library this
     * account cannot reach with one sentence and no way forward. The three want different
     * answers: one is worth retrying, one is not, and only one of them is anybody's fault.
     */
    if (error || !data) {
        return (
            <Stack gap="md" align="flex-start">
                <LoadFailed error={error} what="this item" onRetry={() => void refetchItem()} />
                {headerPlace}
            </Stack>
        );
    }

    // The moment a tag's menu offers as its picture: the playhead, read when the menu is
    // pressed, or the photograph itself (§6 "A tag's picture").
    const moment = {
        mediaId: data.id,
        kind: data.kind,
        atMs: () => (data.kind === "video" ? Math.round(positionRef.current) : null),
    };

    /**
     * Previous and next, in the stage's bar (§14b).
     *
     * There rather than in the row above the stage, because the bar is what is on screen in
     * fullscreen -- where a phone had no way to the next item at all. Only with a set behind the
     * item, as the position is.
     */
    const steps =
        sequence.position !== null
            ? {
                  previous: sequence.previousId ? () => go(sequence.previousId) : null,
                  next: sequence.nextId ? () => go(sequence.nextId) : null,
              }
            : null;

    /**
     * The rating in the bar of a full screen, where the row under the stage is gone (§14b), and
     * on the remote while casting, where it is a long scroll down (§11).
     */
    const stageJudge = (
        <RatingControl
            rating={shownRating}
            favorite={shownFavorite}
            onChange={setOpinion}
            celebration={flash && isGrand(flash) ? flash : null}
            large
        />
    );

    /** The performer to ask about, on a full screen, where the People panel is gone. */
    const stageAsk = (
        <StageAsk
            itemId={data.id}
            flash={flashControl}
            hotkeys={!overlayOpen && !trashOpen && !helpOpen && !whoIsThisOpen}
        />
    );

    /** Out of a full screen and back to the set, as the link above the stage goes. */
    const closeStage = returnTo
        ? () => {
              // The wall and the tasting have the whole screen themselves; nothing else does.
              if (!walksShowcaseSet(pathOf(returnTo)) && document.fullscreenElement) {
                  void document.exitFullscreen().catch(() => undefined);
              }

              leaveViewer(returnTo, id, sequence.page, router);
          }
        : undefined;

    /**
     * The bin, in the bar's "more" menu: in fullscreen the row under the stage is gone, and
     * without a keyboard it was out of reach there.
     */
    const stageMenu = (
        <>
            <Menu.Label>This item</Menu.Label>
            {/* The any-tag box (§14 "Hotkeys"), from the bar: the way to it without a keyboard,
                and where its key is shown, since in full screen nothing else names it. */}
            <Menu.Item
                leftSection={<TagKindGlyph kind="tag" size={16} />}
                rightSection={<Kbd size="xs">{actionKeys("anyTag")[0]}</Kbd>}
                onClick={() => openQuickTag("any")}
            >
                Tag…
            </Menu.Item>
            {trashable === "allowed" && (
                <Menu.Item
                    color="oxblood"
                    leftSection={<TrashGlyph size={16} />}
                    onClick={trashDialog.open}
                >
                    Move to trash
                </Menu.Item>
            )}
        </>
    );

    /** "More like this" (§5e), from this moment of a film or from the photograph itself. */
    const moreLikeThis = () =>
        router.push(
            `/?${viewToParams({
                ...DEFAULT_VIEW,
                mode: "grid",
                like:
                    data.kind === "video"
                        ? `${data.id}@${Math.round(positionRef.current)}`
                        : data.id,
            }).toString()}`
        );

    /** The neighbourhood (§5e), around the moment on screen, over the film paused. */
    const openNeighbourhood = () => {
        const element = elementRef.current;

        resumeAfterNeighbourhood.current = element !== null && !element.paused;
        element?.pause();
        setNeighbourhoodFrom({
            id: data.id,
            atMs: data.kind === "video" ? Math.round(positionRef.current) : null,
            picture: data.coverUrl,
        });
    };
    const closeNeighbourhood = () => {
        setNeighbourhoodFrom(null);
        if (resumeAfterNeighbourhood.current) void elementRef.current?.play().catch(() => {});
    };
    /** Watching the one in the middle: here at that moment, or there as a jump is. */
    const watchFromNeighbourhood = (target: { id: string; atMs: number | null }) => {
        resumeAfterNeighbourhood.current = false;
        setNeighbourhoodFrom(null);

        if (target.id === data.id) {
            if (target.atMs !== null) seekAndShow(target.atMs);
            void elementRef.current?.play().catch(() => {});
        } else {
            jumpTo(target);
        }
    };

    /** Whether the Find menu offers "Who is this?" (§5f). */
    const asksWho =
        hasScope("admin") && roomRuns("faces") && (data.kind === "image" || mode === "player");

    return (
        <Stack gap="lg">
            {headerPlace}

            {/* Above the player, not below it: the explanation has to arrive before the
                viewer has decided the app is broken. Only once this browser has refused the
                original -- until then it is being played, and may well play. */}
            {playerFailed && (
                <TranscodeNotice
                    mediaId={data.id}
                    failure={playerFailed}
                    source={data.playbackSource}
                    blockers={data.playbackBlockers}
                />
            )}

            <StageFrame ref={stageRef} flash={flash}>
                {mode === "player" ? (
                    <VideoPlayer
                        warmSource="viewer"
                        mediaId={data.id}
                        durationMs={data.durationMs}
                        startAtMs={startAtMs}
                        // Where the room looks first, only in review mode: watching opens
                        // at the start, so whole recordings can still be queued (§21).
                        roomStartMs={
                            reviewing
                                ? reviewStartMs(
                                      getActiveDomain(),
                                      data.durationMs,
                                      data.firstFaceMs
                                  )
                                : null
                        }
                        spriteVttUrl={data.spriteVttUrl}
                        poster={data.coverUrl}
                        autoPlay={autoplayOnOpen}
                        // Kept current so the capture button can read the playhead
                        // without this page re-rendering four times a second (§13).
                        positionRef={positionRef}
                        elementRef={elementRef}
                        preloadMediaId={warmableVideo}
                        /*
                         * Warm the part that will actually be played (§8b).
                         *
                         * Usually the beginning, but not for an item left part way earlier in
                         * this visit: the player seeks there on arrival, `preload="auto"`
                         * buffers from the element's own `currentTime`, and a warm of the
                         * opening would stall at 4:32 exactly as if it had never been warmed.
                         */
                        preloadStartMs={
                            nextDetail.data
                                ? (resumeTarget(
                                      visitPosition(nextDetail.data.id),
                                      nextDetail.data.durationMs
                                  ) ??
                                  // Where the next one will open in review mode, or the
                                  // warm buffers a beginning nobody is shown (§21).
                                  (reviewing
                                      ? reviewStartMs(
                                            getActiveDomain(),
                                            nextDetail.data.durationMs,
                                            nextDetail.data.firstFaceMs
                                        )
                                      : null))
                                : null
                        }
                        span={preview}
                        onSpanEnded={() => setPreview(null)}
                        clipMarks={data.clips}
                        selection={selection}
                        onMarkIn={(atMs) =>
                            setSelection((current) => ({
                                startMs: atMs,
                                // Keeps an out point already past the new in point, so
                                // nudging the start of a marked span does not clear the end.
                                endMs:
                                    current?.endMs !== null &&
                                    current?.endMs !== undefined &&
                                    current.endMs > atMs
                                        ? current.endMs
                                        : null,
                            }))
                        }
                        onMarkOut={(atMs) =>
                            setSelection((current) =>
                                current && atMs > current.startMs
                                    ? { ...current, endMs: atMs }
                                    : current
                            )
                        }
                        // The control and the key live with the picture; what to do
                        // with the frame is the page's business (§13).
                        onCapture={
                            data.kind === "video" ? (atMs) => capture.mutate(atMs) : undefined
                        }
                        capturing={capture.isPending}
                        captureFailed={capture.isError}
                        // Released while the enlarged view is open, or its arrows would
                        // move between frames and seek the video at the same time -- and
                        // while the trash confirmation is, whose buttons take space.
                        hotkeys={!overlayOpen && !trashOpen && !helpOpen}
                        seekRef={seekRef}
                        // Rolling onward is a separate consent from playing what you
                        // opened, so it is a separate switch and is off by default.
                        onEnded={
                            rollOn && !repeat && sequence.nextId
                                ? () => go(sequence.nextId)
                                : undefined
                        }
                        repeat={repeat}
                        // A file that claimed it could play and then could not. The stage
                        // shows its cover instead of nothing, and the show moves on (§8b).
                        onUnplayable={setPlayerFailed}
                        steps={steps}
                        menuItems={stageMenu}
                        judge={stageJudge}
                        suggestion={stageAsk}
                        onClose={closeStage}
                        cast={castControl}
                        castItem={
                            <CastItemRow
                                title={data.title}
                                judge={stageJudge}
                                performers={data.tags.filter(
                                    (tag) => tag.kind === "performer" && !tag.private
                                )}
                                onTag={() => openQuickTag("any")}
                            />
                        }
                        captureMarks={captureMarks}
                        caption={{
                            title: data.title,
                            ...captionNames(data.tags),
                        }}
                    />
                ) : (
                    <StillStage
                        mediaId={data.id}
                        src={stillSource(data)}
                        alt={data.title}
                        preloadMediaId={sequence.nextId}
                        preloadSrc={warmableStill}
                        // Held while "Who is this?" asks about it, as the film is paused.
                        dwellMs={whoIsThisOpen || quickField !== null ? null : hold}
                        onDwellEnded={onDwellEnded}
                        dwellSeconds={dwellSeconds}
                        onDwellSeconds={setDwellSeconds}
                        // Released while the enlarged frame view or the trash confirmation
                        // is open, so nothing fights this stage for the same keystroke.
                        hotkeys={!overlayOpen && !trashOpen && !helpOpen}
                        steps={steps}
                        menuItems={stageMenu}
                        judge={stageJudge}
                        suggestion={stageAsk}
                        onClose={closeStage}
                        caption={{
                            title: data.title,
                            ...captionNames(data.tags),
                        }}
                    />
                )}
            </StageFrame>

            <StageTitle title={data.title}>
                {/* One height for every action on the row. On a phone it becomes two rows: the
                    glasses and the heart on their own, thumb-sized, then the actions as bare icons
                    with the bin pushed to the far end -- laid out like the player's bar above
                    them, not a keypad of tiles. In one row, icon-only, they still overflowed
                    a 360px screen by half again.

                    Wraps at every width: with the look buttons and Who is this? it is wider
                    than a tablet, and unwrapped it pushed the whole page sideways -- the
                    contact sheet's panel went half off the right edge with it. */}
                <Group gap={narrow ? "xs" : "md"} wrap="wrap" w={narrow ? "100%" : undefined}>
                    {/* The most frequent act on this page after playing it. */}
                    {/* Controlled by the page, which saves for it: the keys and the clicks are
                        one path, so both get the message over the picture and both make the
                        row burst (§14b). */}
                    <Box w={narrow ? "100%" : undefined}>
                        <RatingControl
                            rating={shownRating}
                            favorite={shownFavorite}
                            onChange={setOpinion}
                            celebration={flash && isGrand(flash) ? flash : null}
                            large={narrow}
                        />
                    </Box>

                    {/* Review (§14d), while it is on: the pass, and whether this item is marked. */}
                    <ReviewControl
                        mediaId={data.id}
                        reviews={data.reviews}
                        passes={passes}
                        reviewing={reviewing}
                        current={reviewPass}
                        onStop={toggleReviewMode}
                        onReviewFor={setReviewMode}
                        onNewPass={() => setNamingPass(true)}
                    />

                    {/* The way anything gets into a playlist (§14b). Here because this is
                        where you decide you want it -- the decision is made watching the
                        thing, not later in a list of lists. */}
                    <AddToPlaylist mediaId={data.id} iconOnly={narrow} />

                    {/* From the moment on screen to somewhere else (§5e, §5f). Not in a room that
                        does not embed (§21), where it would always come back empty; the faces are
                        an administrator's, and a film's only while it plays, being a moment. */}
                    <ItemMenu
                        label="Find"
                        glyph={<LookAlikeGlyph size={narrow ? 20 : 16} />}
                        narrow={narrow}
                        busy={closest.finding}
                        entries={[
                            roomRuns("embed") && {
                                label: "More like this",
                                title: "The library, by how much it looks like this moment",
                                glyph: <LookAlikeGlyph size={18} />,
                                onClick: moreLikeThis,
                            },
                            roomRuns("embed") && {
                                label: "Closest frame",
                                title: "Jump to the frame most like this one, in another video",
                                glyph: <ClosestFrameGlyph size={18} />,
                                onClick: () => closest.find(data.kind),
                            },
                            roomRuns("embed") && {
                                label: "Neighbourhood",
                                title: "What is near this moment",
                                glyph: <NeighbourhoodGlyph size={18} />,
                                onClick: openNeighbourhood,
                            },
                            asksWho && {
                                label: "Who is this?",
                                title: "Find this face across the library",
                                glyph: <SomebodyGlyph size={18} />,
                                onClick: () => whoIsThisRef.current?.(),
                            },
                        ]}
                    />

                    {narrow ? (
                        <ActionIcon
                            variant="subtle"
                            color="gray"
                            size={TOUCH_TARGET}
                            onClick={details.open}
                            aria-label="Details"
                            title="Details"
                        >
                            <InfoIcon size={20} />
                        </ActionIcon>
                    ) : (
                        <Button variant="default" onClick={details.open} leftSection={<InfoIcon />}>
                            Details
                        </Button>
                    )}

                    {/* The bin among the rest, for a phone with no Delete key: the confirmation
                        is what stands between a stray thumb and it. Absent without the scope or on
                        a read-only root, like every other way in (§18.1). */}
                    <ItemMenu
                        label="More"
                        glyph={<MoreGlyph />}
                        narrow={narrow}
                        iconOnly
                        entries={[
                            !reviewing &&
                                !narrow && {
                                    label: "Review",
                                    title: "Each waits for d instead of rolling on",
                                    glyph: <CheckGlyph size={18} />,
                                    keys: <Kbd size="xs">{actionKeys("reviewMode")[0]}</Kbd>,
                                    onClick: toggleReviewMode,
                                },
                            trashable === "allowed" && {
                                label: "Move to trash",
                                glyph: <TrashGlyph size={18} />,
                                keys: <Kbd size="xs">{actionKeys("trash")[0]}</Kbd>,
                                danger: true,
                                onClick: trashDialog.open,
                            },
                        ]}
                    />
                </Group>
            </StageTitle>

            {neighbourhoodFrom !== null && (
                <Neighbourhood
                    opened
                    start={neighbourhoodFrom}
                    kind={data.kind}
                    narrow={narrow}
                    onClose={closeNeighbourhood}
                    onWatch={watchFromNeighbourhood}
                />
            )}

            {/* It takes the keys while open, as the frame view does (§5f). */}
            {asksWho && (
                <WhoIsThis
                    mediaId={data.id}
                    source={
                        data.kind === "image"
                            ? { kind: "image", src: stillSource(data) }
                            : { kind: "video", positionRef, elementRef }
                    }
                    openRef={whoIsThisRef}
                    onOpenChange={setWhoIsThisOpen}
                />
            )}

            {/* Every frame this item has (§13) -- the generated ones as well as captures.

                It appeared only once somebody had captured one, which made the frames the
                generator had already made invisible until then, and put choosing a cover
                behind the Details button. It is always here now for a film, in video order, a
                tap going to the frame's moment like the contact sheet, and the cover is chosen
                from each tile's menu -- the Details panel no longer carries a second copy.
                A photograph is its own cover and has no strip. */}
            {/* While casting the captures ride on the frames above as pins, and what is left
                here -- choosing a cover, keeping a capture -- is not where to go next. So it
                folds to a line, closed each time a cast begins (§11). */}
            {data.kind === "video" &&
                data.frames.length > 0 &&
                (castControl?.active && !framesOpen ? (
                    <Group>
                        <Button
                            variant="subtle"
                            color="gray"
                            size="compact-sm"
                            mih={TOUCH_TARGET}
                            onClick={() => setFramesOpen(true)}
                        >
                            Frames · {data.frames.length}
                        </Button>
                    </Group>
                ) : (
                    <Stack gap="xs">
                        <SectionLabel>Frames</SectionLabel>
                        <FrameStrip
                            mediaId={data.id}
                            frames={data.frames}
                            onSeek={seekAndShow}
                            onLightboxChange={setLightboxOpen}
                        />
                    </Stack>
                ))}

            {/* Marking a span, while one is being marked (§14d).

                Absent otherwise: a permanent bar with nothing in it would take a row of vertical
                space from the screen with least to spare, in order to say nothing. */}
            {selection && data.kind === "video" && (
                <ClipBar
                    selection={selection}
                    saving={createClip.isPending}
                    onClear={() => setSelection(null)}
                    onPlay={playSpan}
                    onSave={(input) => createClip.mutate({ mediaId: data.id, input })}
                />
            )}

            {/* This viewer's spans of this item, in timeline order (§14d). */}
            {data.clips.length > 0 && (
                <ClipStrip
                    clips={data.clips}
                    coverUrl={data.coverUrl}
                    onPlay={(clip) =>
                        playSpan({ startMs: clip.startMs, endMs: clip.endMs, speed: clip.speed })
                    }
                />
            )}

            {/* What you write about it (§14b): each facet, then the note.

                After everything the item already has and before where to go next -- they are
                about this item, and Up next is the way off it. On the page rather than in the
                Details drawer, which covered the film while you described it. Each facet has
                its own heading rather than sharing a "Tags" one: they are one mechanism, but
                the navigation treats Performers, Sources and Keywords as separate things and
                so does this. The note is keyed by the item because Prev and Next reuse this
                page, and a draft must not follow you onto the next one. */}
            {/* Performers across the page's width, the rest beside the note: who is tagged and
                who the faces found in it are one list (§5f "People in this item"), with room for
                a card each and, for administrators, who else may be in it. */}
            <ItemPerformers
                mediaId={data.id}
                values={data.tags.filter((tag) => tag.kind === "performer" && !tag.private)}
                faces={hasScope("admin")}
                moment={moment}
                onSeek={seekAndShow}
            />

            <div className={classes.writing}>
                <TagEditor
                    mediaId={data.id}
                    tags={data.tags}
                    except={["performer"]}
                    moment={moment}
                />
                <Stack gap="xs">
                    <SectionLabel>Note</SectionLabel>
                    <MediaNote key={data.id} mediaId={data.id} note={data.note} />
                </Stack>
            </div>

            {/* What is coming, and whether to go there by itself (§14b).

                Below the title rather than under the player: the player and its name are
                what the page is for, and a filmstrip wedged between them pushes the title
                off a phone screen. Absent entirely when there is nothing after this item, so
                the last item of a set does not carry an empty shelf.

                The autoplay switches used to sit in this header, on the grounds that they
                were about this strip. They are in the Playback menu now -- see there for why. */}
            {sequence.upcoming.length > 0 && (
                <Stack gap="xs">
                    <SectionLabel>Up next</SectionLabel>

                    <Group gap="sm" wrap="nowrap" className={classes.upNext}>
                        {sequence.upcoming.map((item) => (
                            <Box
                                key={item.id}
                                component="button"
                                type="button"
                                className={classes.upNextItem}
                                onClick={() => go(item.id)}
                                title={item.title}
                            >
                                {item.coverUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={item.coverUrl}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                    />
                                ) : (
                                    <Box className={classes.upNextBlank} />
                                )}
                                <Text size="xs" lineClamp={1}>
                                    {item.title}
                                </Text>
                            </Box>
                        ))}
                    </Group>
                </Stack>
            )}

            {/* The panel can send the player to a moment -- a text finding carries the
                position it was read from, and checking one means looking at that frame. */}
            <MediaDetailsDrawer
                detail={data}
                opened={detailsOpen}
                onClose={details.close}
                onSeek={seekAndShow}
                onTrash={trashable === "allowed" ? trashDialog.open : null}
            />

            <ViewerKeysHelp opened={helpOpen} onClose={closeHelp} />

            {/* Keyed by the item: what is typed, and the writes' queues, are this one's. The name in
                the key is needed: the trash dialogue below is a sibling keyed by the same item, and
                under one key React lost track of this box and left it on the screen, open and
                deaf to its own X. */}
            <QuickTag
                key={`quickTag:${data.id}`}
                mediaId={data.id}
                tags={data.tags}
                field={quickField}
                onClose={closeQuickTag}
                onSaid={(state, text) =>
                    showFlash(
                        state === "failed"
                            ? { state, subject: "refused", text }
                            : { state, subject: "note", text }
                    )
                }
            />

            {/* A new pass from the menu, or the one review mode needs to start. Closed
                with no pass to review for, it leaves the mode rather than stranding it. */}
            <NameReviewPass
                opened={namingPass || needsPass}
                onClose={() => {
                    setNamingPass(false);
                    if (needsPass) setReviewMode(false);
                }}
                onCreated={(pass) => {
                    setNamingPass(false);
                    setReviewMode(pass.id);
                }}
            />

            {/* Only for somebody who can use it: it fetches the item's copies ahead of being
                opened (see there), which nobody else needs. Keyed by the item, because this
                page survives stepping to the next one and the ticks belong to this one. */}
            {trashable === "allowed" && (
                <TrashConfirm
                    key={`trash:${data.id}`}
                    opened={trashOpen}
                    onClose={trashDialog.close}
                    mediaId={data.id}
                    title={data.title}
                    duplicate={data.duplicate}
                    onDeleted={afterDelete}
                />
            )}
        </Stack>
    );
};

export default MediaPage;
