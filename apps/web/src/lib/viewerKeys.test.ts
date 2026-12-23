import { describe, expect, it } from "vitest";

import {
    actionKeys,
    VIEWER_KEY_GROUPS,
    VIEWER_KEYS,
    facetField,
    fieldForPress,
    fieldKey,
    fieldTitle,
    keyPress,
    stageAction,
    stageKeys,
    type StageMode,
    type ViewerField,
} from "./viewerKeys";

/**
 * The viewer's one key map (§14 "Hotkeys"). Every player answers from it, so the only place a
 * clash can be seen before somebody presses the key is here.
 */

const FIELDS: ViewerField[] = ["performer", "source", "tag", "privateTag", "note"];

const MODES: StageMode[] = ["viewer", "clip", "reel", "tasting", "showcase"];

describe("the viewer's keys", () => {
    it.each(MODES)("claims no press twice in the %s", (mode) => {
        const presses = stageKeys(mode).flatMap((binding) => binding.presses);
        const repeated = presses.filter((press, index) => presses.indexOf(press) !== index);

        expect(repeated).toEqual([]);
    });

    it("gives a press one meaning in every mode", () => {
        // In the viewer these two belong to a field being typed in or a clip being marked.
        const fieldKeys = new Set(["Enter", "Escape"]);
        const presses = new Set(VIEWER_KEYS.flatMap((binding) => binding.presses));
        const clashes = [...presses].filter(
            (press) =>
                !fieldKeys.has(press) &&
                VIEWER_KEYS.filter((binding) => binding.presses.includes(press)).length > 1
        );

        expect(clashes).toEqual([]);
    });

    it("answers the viewer's playing keys in the tasting, and rates only with the numpad", () => {
        expect(stageAction("tasting", "Space")).toBe("play");
        expect(stageAction("tasting", "Shift+ArrowLeft")).toBe("seek");
        expect(stageAction("tasting", "Digit3")).toBe("percent");
        expect(stageAction("tasting", "Numpad3")).toBe("rate");
        expect(stageAction("tasting", "r")).toBeNull();
        expect(stageAction("showcase", "Space")).toBe("play");
        expect(stageAction("showcase", "Digit3")).toBeNull();
        expect(stageAction("showcase", "s")).toBeNull();
    });

    it("gives each tooltip's control one binding, with keys to show", () => {
        const actions = VIEWER_KEYS.flatMap((binding) => (binding.action ? [binding.action] : []));

        expect(new Set(actions).size).toBe(actions.length);
        for (const action of actions) expect(actionKeys(action).length).toBeGreaterThan(0);
    });

    it("gives every field exactly one key", () => {
        for (const field of FIELDS) {
            expect(VIEWER_KEYS.filter((binding) => binding.field === field)).toHaveLength(1);
        }
    });

    it("puts every binding in a group the help draws", () => {
        const groups = new Set(VIEWER_KEY_GROUPS.map(({ group }) => group));

        for (const binding of VIEWER_KEYS) expect(groups.has(binding.group)).toBe(true);
    });

    it("keeps the keys fingers already know", () => {
        const owner = (press: string) =>
            VIEWER_KEYS.find((binding) => binding.presses.includes(press))?.does;

        expect(owner("n")).toBe("Next item");
        expect(owner("d")).toMatch(/reviewed/);
        expect(owner("[")).toMatch(/in point/);
        expect(owner("Space")).toMatch(/Play/);
    });
});

describe("naming a keystroke", () => {
    it("tells the number row from the numpad", () => {
        expect(keyPress({ key: "3", code: "Digit3", shiftKey: false })).toBe("Digit3");
        expect(keyPress({ key: "3", code: "Numpad3", shiftKey: false })).toBe("Numpad3");
    });

    it("carries Shift in the character for a printable key", () => {
        expect(keyPress({ key: "t", code: "KeyT", shiftKey: false })).toBe("t");
        expect(keyPress({ key: "T", code: "KeyT", shiftKey: true })).toBe("T");
        // With Caps Lock on, a bare d is still "done" and Shift+D still the mode.
        expect(keyPress({ key: "D", code: "KeyD", shiftKey: false })).toBe("d");
        expect(keyPress({ key: "d", code: "KeyD", shiftKey: true })).toBe("D");
        expect(keyPress({ key: "?", code: "Slash", shiftKey: true })).toBe("?");
    });

    it("names space and the named keys", () => {
        expect(keyPress({ key: " ", code: "Space", shiftKey: false })).toBe("Space");
        expect(keyPress({ key: "ArrowLeft", code: "ArrowLeft", shiftKey: true })).toBe(
            "Shift+ArrowLeft"
        );
    });
});

describe("jumping to a field", () => {
    it("finds the field a press belongs to", () => {
        expect(fieldForPress("w")).toBe("performer");
        expect(fieldForPress("T")).toBe("privateTag");
        expect(fieldForPress("n")).toBeNull();
    });

    it("opens the tag boxes in the tasting, which has no note", () => {
        expect(fieldForPress("w", "tasting")).toBe("performer");
        expect(fieldForPress("T", "tasting")).toBe("privateTag");
        expect(fieldForPress("r", "tasting")).toBeNull();
        expect(stageAction("tasting", "e")).toBe("anyTag");
        expect(fieldForPress("w", "showcase")).toBeNull();
    });

    it("knows each facet box's field", () => {
        expect(facetField("performer", "public")).toBe("performer");
        expect(facetField("source", "public")).toBe("source");
        expect(facetField("tag", "public")).toBe("tag");
        expect(facetField("tag", "private")).toBe("privateTag");
        expect(facetField("studio", "public")).toBeNull();
        expect(fieldKey("privateTag")).toEqual(["Shift", "T"]);
        expect(fieldKey("note")).toEqual(["r"]);
    });

    it("names a field in the room's words", () => {
        const gameRoom = (kind: string) =>
            ({ performer: "Players", source: "Games", tag: "Keywords" })[kind] ?? kind;

        expect(fieldTitle("performer", gameRoom)).toBe("Players");
        expect(fieldTitle("source", gameRoom)).toBe("Games");
        expect(fieldTitle("privateTag", gameRoom)).toBe("Private keywords");
        expect(fieldTitle("note", gameRoom)).toBe("Note");
    });
});
