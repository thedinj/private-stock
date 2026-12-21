/**
 * Which jumbotron the room runs (§14). Both are built and kept working; this picks one.
 *
 * - `wall`: the viewer's stills, topped up with covers, drifting down in tilted columns.
 * - `reels`: three films as strips of their own scrubber frames, drifting sideways.
 *
 * A constant rather than a setting: it is a design choice still being made, not a preference
 * anybody is meant to set.
 */
export type HeroStyle = "wall" | "reels";

export const HERO_STYLE: HeroStyle = "wall";
