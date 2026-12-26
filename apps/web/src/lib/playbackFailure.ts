/**
 * Why the player gave up on a file (§8 "Saying why it stopped").
 *
 * - `refused`: this browser will not play it at all -- the format, or a file it could not open.
 * - `damaged`: it opened, and then some part of it would not decode.
 * - `interrupted`: it opened, and then its bytes stopped arriving.
 */
export type PlaybackFailure = "refused" | "damaged" | "interrupted";

/** `MediaError`'s own codes, written out so this runs where there is no DOM. */
const MEDIA_ERR_NETWORK = 2;
const MEDIA_ERR_DECODE = 3;

export const playbackFailure = (errorCode: number | undefined): PlaybackFailure => {
    switch (errorCode) {
        case MEDIA_ERR_NETWORK:
            return "interrupted";
        case MEDIA_ERR_DECODE:
            return "damaged";
        default:
            return "refused";
    }
};
