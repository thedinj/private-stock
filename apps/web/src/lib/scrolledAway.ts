/** Where the page was, and whether the header is out of the way. */
export interface ScrolledAway {
    y: number;
    away: boolean;
}

/** Near the top the header is always there. */
const TOP_PX = 120;
/** Less than this is a finger settling, not a direction. */
const SLACK_PX = 6;
/** More than this at once is a page being put back where it was, not somebody scrolling. */
const JUMP_PX = 600;

/**
 * Whether the header slides away (§14 "The header"): going down hides it, any move back up
 * returns it. `y` is clamped by the caller, so a phone's bounce at the foot is not a move up.
 */
export const nextScrolledAway = (last: ScrolledAway, y: number): ScrolledAway => {
    const moved = y - last.y;

    if (y <= TOP_PX) return { y, away: false };
    if (Math.abs(moved) > JUMP_PX) return { ...last, y };
    if (Math.abs(moved) < SLACK_PX) return last;

    return { y, away: moved > 0 };
};
