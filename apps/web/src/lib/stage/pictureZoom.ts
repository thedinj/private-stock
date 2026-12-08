/**
 * Where a zoomed picture sits (§14b "Looking closely"). The arithmetic only; the hands are in
 * `usePictureZoom`.
 *
 * Scale 1 is the picture fitted to its box. The offset is the picture's centre from the box's,
 * in CSS pixels, so a fitted picture is always `FITTED` whatever the box's shape.
 */

export interface ZoomView {
    scale: number;
    x: number;
    y: number;
}

/** A point, or a distance, in CSS pixels. From the box's centre, where it is a point. */
export interface ZoomPoint {
    x: number;
    y: number;
}

export interface Size {
    width: number;
    height: number;
}

/** The box, and the picture in it. */
export interface ZoomFrame {
    box: Size;
    /** The picture as fitted to the box. */
    fitted: Size;
    /** The scale at which one pixel of the picture is one pixel of the screen. */
    native: number;
    /** How much of the box's top and bottom something is laid over, such as the bar. */
    covered?: Covered;
}

export interface Covered {
    top: number;
    bottom: number;
}

export const FITTED: ZoomView = { scale: 1, x: 0, y: 0 };

/** How far past 1:1, and past fitted, there is anything to see. */
const MOST = 4;

/** A double-tap must visibly do something: under this, 1:1 is hardly a zoom. */
const WORTH_IT = 1.5;

const NEAR = 0.001;

export const sameScale = (a: number, b: number): boolean => Math.abs(a - b) < NEAR * Math.max(a, b);

export const isFitted = (view: ZoomView): boolean => sameScale(view.scale, 1);

/**
 * `dpr` is what makes 1:1 honest: a screen at 2× draws four of its pixels in each CSS pixel, and
 * a picture at its CSS size there is enlarged.
 */
export const zoomFrame = (box: Size, picture: Size, dpr: number): ZoomFrame | null => {
    if (![box.width, box.height, picture.width, picture.height, dpr].every((n) => n > 0)) {
        return null;
    }

    const contain = Math.min(box.width / picture.width, box.height / picture.height);

    return {
        box,
        fitted: { width: picture.width * contain, height: picture.height * contain },
        native: 1 / (contain * dpr),
    };
};

/** A picture smaller than the box is enlarged to fit it, so its 1:1 is below fitted. */
export const zoomRange = ({ native }: ZoomFrame): { min: number; max: number } => ({
    min: Math.min(1, native),
    max: MOST * Math.max(1, native),
});

const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value));

/** How far past fitted the room beside what is covered is all there, so it arrives smoothly. */
const ROOM_BY = 0.1;

/**
 * Within range, with no edge pulled inside the box; centred on an axis where it fits. Except that
 * a zoomed picture's top and bottom can be brought clear of what is laid over the box.
 */
export const settle = (view: ZoomView, frame: ZoomFrame): ZoomView => {
    const { min, max } = zoomRange(frame);
    const scale = clamp(view.scale, min, max);
    const roomX = Math.max(0, (frame.fitted.width * scale - frame.box.width) / 2);
    const beyond = (frame.fitted.height * scale - frame.box.height) / 2;
    const clear = clamp((scale - 1) / ROOM_BY, 0, 1);
    const roomDown = Math.max(0, beyond + clear * (frame.covered?.top ?? 0));
    const roomUp = Math.max(0, beyond + clear * (frame.covered?.bottom ?? 0));

    // `+ 0` so that no room is never negative zero.
    return {
        scale,
        x: clamp(view.x, -roomX, roomX) + 0,
        y: clamp(view.y, -roomUp, roomDown) + 0,
    };
};

/** To `scale`, keeping what is under `point` where it is, as far as the edges allow. */
export const zoomAt = (
    view: ZoomView,
    scale: number,
    point: ZoomPoint,
    frame: ZoomFrame
): ZoomView => {
    const { min, max } = zoomRange(frame);
    const to = clamp(scale, min, max);
    const ratio = to / view.scale;

    return settle(
        {
            scale: to,
            x: point.x - (point.x - view.x) * ratio,
            y: point.y - (point.y - view.y) * ratio,
        },
        frame
    );
};

/** A step of the wheel or a key, which stops at fitted and at 1:1 rather than passing them. */
export const steppedScale = (from: number, factor: number, { native }: ZoomFrame): number => {
    const to = from * factor;
    const passed = [1, native].filter(
        (stop) => !sameScale(stop, from) && stop > Math.min(from, to) && stop < Math.max(from, to)
    );

    return passed.length === 0 ? to : factor > 1 ? Math.min(...passed) : Math.max(...passed);
};

/** Where a double-tap goes from fitted. */
export const tapScale = ({ native }: ZoomFrame): number => (native >= WORTH_IT ? native : 2);

/** At 1:1 the picture's corner lands on a whole screen pixel, or every pixel is smeared on two. */
export const snapToPixels = (
    view: ZoomView,
    frame: ZoomFrame,
    corner: ZoomPoint,
    dpr: number
): ZoomView => {
    if (!sameScale(view.scale, frame.native)) return view;

    const snap = (offset: number, start: number, box: number, fitted: number): number => {
        const still = start + (box - fitted * view.scale) / 2;

        return Math.round((still + offset) * dpr) / dpr - still;
    };

    return {
        scale: view.scale,
        x: snap(view.x, corner.x, frame.box.width, frame.fitted.width),
        y: snap(view.y, corner.y, frame.box.height, frame.fitted.height),
    };
};

/** "Fit", or how large it is against 1:1. */
export const zoomLabel = (view: ZoomView, frame: ZoomFrame | null): string =>
    frame === null || isFitted(view) ? "Fit" : `${Math.round((view.scale / frame.native) * 100)}%`;
