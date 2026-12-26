/** The least and most of the band a picture's shape may claim: a phone's video, and short of 16:9. */
const MIN_ASPECT = 0.62;
const MAX_ASPECT = 1.5;

interface Shape {
    width: number | null;
    height: number | null;
}

const aspectOf = ({ width, height }: Shape): number => (width && height ? width / height : 16 / 9);

/** A print's share of the band's width: the picture's own shape, within reason. */
export const printAspect = (picture: Shape): number =>
    Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, aspectOf(picture)));

/**
 * The `object-position` that brings a point of a picture to the middle of a box of this shape, as
 * far as the picture's edges allow. It is trimmed on one axis at most, so only that one moves.
 */
export const printPosition = (
    picture: Shape,
    focus: { x: number; y: number },
    boxAspect: number
): string => {
    const ratio = boxAspect / aspectOf(picture);
    /** Along a trimmed axis, `shown` of the picture is in view. */
    const along = (at: number, shown: number): string => {
        const slack = 1 - shown;
        const offset = slack < 0.001 ? 0.5 : (at - shown / 2) / slack;

        return `${(Math.min(1, Math.max(0, offset)) * 100).toFixed(1)}%`;
    };

    return `${along(focus.x, Math.min(1, ratio))} ${along(focus.y, Math.min(1, 1 / ratio))}`;
};
