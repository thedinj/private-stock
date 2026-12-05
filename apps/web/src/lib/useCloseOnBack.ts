import { useEffect, useRef } from "react";

/**
 * Back closes an overlay rather than leaving the page under it (§14).
 *
 * On a phone a full-screen view *is* the page as far as anyone holding it can tell, and the
 * system Back gesture is how you leave a page -- so pressing it on an enlarged capture threw
 * away the list behind it as well, which is two steps for one press.
 *
 * While any overlay is open, one history entry is pushed at the same address, marked as ours.
 * Back pops it and every open overlay closes; nothing else moves, because the entry underneath
 * is the page as it was. Closed any other way -- its own button, Escape, a tap -- the entry is
 * taken back off once no overlay is left open, so the history ends as it began and the next
 * Back leaves the page.
 *
 * **One entry for all of them**, not one each: one overlay often hands over to another in the
 * same render -- a face's closer look to the item played beside it, one face's look to the
 * next. An entry each would take the first off and push the second in one go, and the pending
 * `back()` would then pop the second's entry and close it the moment it opened. So taking the
 * entry off waits a tick, and an overlay that opened meanwhile keeps it.
 *
 * Only taken back off while it is still the current entry. A link followed from inside the
 * overlay has pushed a page on top of it by the time the overlay unmounts, and going back
 * then would undo the navigation; a link like that should `replace` instead (see
 * `FrameLightbox`), so the marker is what it overwrites.
 *
 * **Steps inside an overlay** (`useStepOnBack`) get an entry each above the marker: an item
 * picked in a dialogue, then a moment of it. Back undoes the newest step and leaves the overlay
 * open, which is what a phone's Back means when the dialogue fills the screen. Everything not
 * wanted any more is taken off in one `history.go(-n)`, so closing a dialogue two steps in still
 * leaves the history as it began.
 *
 * Next's App Router patches `pushState` to copy its own tree into the entry, so the marker is
 * a normal router entry and popping back off it is a traversal to the same tree -- no reload,
 * no refetch, no remount.
 */
const MARKER = "__psOverlay";
/** How many steps into an overlay an entry is: 0, or absent, is the overlay itself. */
const STEP = "__psStep";

const onMarker = (): boolean =>
    typeof window !== "undefined" &&
    (window.history.state as Record<string, unknown> | null)?.[MARKER] === true;

const stepOfEntry = (): number => {
    const step = (window.history.state as Record<string, unknown> | null)?.[STEP];

    return typeof step === "number" ? step : 0;
};

type Closer = { current: () => void };

/** The overlays open now, by how each is closed. */
const open = new Set<Closer>();
/**
 * The steps taken inside an open overlay, oldest first, by how each is stepped back from: an item
 * picked from a list, then a moment of it. Back undoes the newest, not the overlay.
 */
const steps: Closer[] = [];
/** Whether the marker entry is in the history, pushed by us and not yet taken off or popped. */
let pushed = false;
/** How many step entries sit above the marker. */
let pushedSteps = 0;

/**
 * Whether a `history.go` of ours is on its way. It lands a task later, and anything pushed
 * before then would be the entry it pops -- a step taken straight after "← Back" would be undone
 * the moment it was taken. So nothing is pushed while it travels; its landing pushes what is
 * wanted by then.
 */
let travelling = false;

const stopListening = (): void => {
    pushed = false;
    pushedSteps = 0;
    window.removeEventListener("popstate", onPopState);
};

function onPopState(): void {
    if (!pushed) return;

    if (travelling) {
        // Our own traversal has landed: read where, then put back what was asked for meanwhile.
        travelling = false;
        if (onMarker()) {
            pushedSteps = stepOfEntry();
        } else {
            stopListening();
        }
        push();
        settle();

        return;
    }

    if (onMarker()) {
        // Back took a step's entry off: the steps above the entry now current are undone, newest
        // first, and the overlay stays.
        const step = stepOfEntry();
        const undone = steps.splice(step);

        pushedSteps = step;
        for (const back of undone.reverse()) back.current();

        return;
    }

    // Back took the marker off: every overlay closes, and none of them takes it off again.
    stopListening();

    const closing = [...open];

    open.clear();
    steps.length = 0;
    for (const close of closing) close.current();
}

/** Pushes what is wanted and not in the history yet: the marker, then an entry a step. */
const push = (): void => {
    if (travelling) return;

    if (!pushed) {
        if (open.size === 0 && steps.length === 0) return;

        window.history.pushState({ [MARKER]: true }, "");
        pushed = true;
        window.addEventListener("popstate", onPopState);
    }

    while (pushedSteps < steps.length) {
        pushedSteps += 1;
        window.history.pushState({ [MARKER]: true, [STEP]: pushedSteps }, "");
    }
};

/**
 * Takes off what is no longer wanted, in one traversal: two `back()` calls in a row are not
 * reliably two steps in every browser. A tick later, so an overlay or a step that opens in the
 * same render keeps the entry.
 */
const settle = (): void => {
    window.setTimeout(() => {
        if (!pushed || travelling) return;

        const keepMarker = open.size > 0 || steps.length > 0;
        const surplus = pushedSteps - steps.length + (keepMarker ? 0 : 1);

        if (surplus <= 0) return;

        // A link followed from inside has put a page on top: going back would undo it.
        if (!onMarker()) {
            if (!keepMarker) stopListening();

            return;
        }

        travelling = true;
        window.history.go(-surplus);
    }, 0);
};

const register = (close: Closer): void => {
    open.add(close);
    push();
};

const unregister = (close: Closer): void => {
    if (!open.delete(close)) return;

    settle();
};

const registerStep = (back: Closer): void => {
    steps.push(back);
    push();
};

const unregisterStep = (back: Closer): void => {
    const index = steps.indexOf(back);

    if (index < 0) return;

    steps.splice(index, 1);
    settle();
};

/** The shared entry's bookkeeping, apart from React: a test seam. */
export const overlayHistory = { register, unregister, registerStep, unregisterStep };

export const useCloseOnBack = (opened: boolean, onClose: () => void): void => {
    // The latest `onClose` without making it a reason to register again.
    const close = useRef(onClose);

    close.current = onClose;

    useEffect(() => {
        if (!opened) return;

        const entry = close;

        register(entry);

        return () => unregister(entry);
    }, [opened]);
};

/**
 * Back steps back inside an open overlay rather than closing it: while `taken` holds, an entry is
 * pushed above the overlay's, and Back pops it and calls `onBack`. Stepped back any other way,
 * the entry is taken off again. Steps nest -- an item, then a moment of it -- and Back undoes the
 * newest first. Used inside an overlay that has `useCloseOnBack`, so the last Back closes it.
 */
export const useStepOnBack = (taken: boolean, onBack: () => void): void => {
    const back = useRef(onBack);

    back.current = onBack;

    useEffect(() => {
        if (!taken) return;

        const entry = back;

        registerStep(entry);

        return () => unregisterStep(entry);
    }, [taken]);
};
