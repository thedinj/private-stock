/**
 * Honors (§6 "Honors"): the one tier above a favorite, for the few that are the very best.
 *
 * Performers only, for now, and this list is the whole of that rule: the server refuses honors on
 * any other kind and the interface offers them on none. The column is on every tag's marks, so
 * another kind is one more word here.
 */
const HONORABLE_KINDS: ReadonlySet<string> = new Set(["performer"]);

export const canHonor = (kind: string): boolean => HONORABLE_KINDS.has(kind);
