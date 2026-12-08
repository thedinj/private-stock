/**
 * A SegmentedControl's `styles` on a phone: 44px segments, and a control as tall as they are.
 *
 * Both halves are needed. The theme pins the control to a toolbar's height, so making only the
 * segments taller -- which is how five places did it -- cut them off at the bottom.
 */
export const TOUCH_SEGMENTS = {
    root: { height: "auto" },
    label: { minHeight: "2.75rem", paddingBlock: 0, justifyContent: "center" },
};
