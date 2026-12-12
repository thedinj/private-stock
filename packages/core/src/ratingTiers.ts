/**
 * What each rating means, in the cellar's words (§6 "Ratings").
 *
 * A rating is still the number 1 to 5 everywhere it is stored, filtered and averaged; these are
 * the names a single value is shown with, so that a 3 reads as a verdict rather than a score.
 * Ranges and averages keep their stars ("4–5★", "3.4★"): a tier name is for one value.
 */
export const RATING_TIERS = [
    {
        rating: 1,
        title: "Corked",
        description: "Faulty bottle. Off aromas, undrinkable. Discard.",
    },
    {
        rating: 2,
        title: "Thin",
        description:
            "Light body, short finish, little character. Acceptable in a pinch but not worth cellar space long-term.",
    },
    {
        rating: 3,
        title: "Balanced",
        description: "Clean, correct, and satisfying. Gets the job done without flaws or thrills.",
    },
    {
        rating: 4,
        title: "Full-Bodied",
        description:
            "Higher quality production with real presence and energy. Either richly appealing on its own or showing a distinctive note while remaining very good.",
    },
    {
        rating: 5,
        title: "Library Selection",
        description:
            "As good as the winery can make it, with something novel or memorable that sets it apart. Worth keeping forever.",
    },
] as const;

export type RatingTier = (typeof RATING_TIERS)[number];

/** The tier for a stored rating; undefined for none, or for anything outside 1–5. */
export const ratingTier = (rating: number | null | undefined): RatingTier | undefined =>
    rating == null ? undefined : RATING_TIERS.find((tier) => tier.rating === rating);
