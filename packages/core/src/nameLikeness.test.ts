import { describe, expect, it } from "vitest";

import { closestNames, comparableName, nameCore } from "./nameLikeness.js";

/** Names alike (§5f): what a handle's trimmings are, and what is not one. */

const closest = (ours: string[], theirs: string[]) =>
    closestNames(ours.map(comparableName), theirs.map(comparableName));

describe("a name without its trimmings", () => {
    it.each([
        ["lucymoon", "lucymon"],
        ["The Real Lucy Moon", "lucymon"],
        ["lucymoonxx", "lucymon"],
        ["xoxolucymoonxoxo", "lucymon"],
        ["its_lucymoon_vip", "lucymon"],
        ["luuucymoon22", "lucymon"],
    ])("%s", (name, core) => expect(nameCore(name)).toBe(core));

    it("keeps descriptive words, which are part of the name", () => {
        expect(nameCore("Little Lucy")).not.toBe(nameCore("Lucy"));
        expect(nameCore("Lucy Girl")).not.toBe(nameCore("Lucy"));
    });

    it("leaves enough of a name, or says there is none", () => {
        expect(nameCore("Theo")).toBe("theo");
        expect(nameCore("Max")).toBeNull();
        expect(nameCore("1234")).toBe("1234");
    });
});

describe("the closest of two performers' names", () => {
    it("finds a handle beside its name, by an alias too", () => {
        expect(closest(["Somebody Else", "lucymoonxo"], ["Lucy Moon"])).toEqual({
            ours: "lucymoonxo",
            theirs: "Lucy Moon",
            likeness: 1,
        });
    });

    it("takes a slip or two in a long name", () => {
        expect(closest(["AlaineCheekz"], ["Alaine Cheeks"])).not.toBeNull();
    });

    it("rules out nothing that is at the line", () => {
        // One slip in five letters, and two in ten: exactly 80%.
        expect(closest(["abcde"], ["abcdf"])?.likeness).toBeCloseTo(0.8);
        expect(closest(["abcdefghij"], ["abcdefghkl"])?.likeness).toBeCloseTo(0.8);
        expect(closest(["abcde"], ["abcfg"])).toBeNull();
    });

    it("leaves a shared first name or surname alone", () => {
        expect(closest(["Lucy Moon"], ["Lucy Hart"])).toBeNull();
        expect(closest(["Lucy Moon"], ["Anna Moon"])).toBeNull();
        expect(closest(["Mia"], ["Mia"])).toBeNull();
    });
});
