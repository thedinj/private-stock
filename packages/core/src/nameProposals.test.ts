import { describe, expect, it } from "vitest";

import { buildTagMatcher } from "./ocrTagMatch";
import {
    alreadyTagged,
    correctHandle,
    groupHandles,
    handleKnown,
    handleOf,
    itemsReadingHandle,
    likelyTag,
    nearAlias,
    proposalNames,
    splitHandle,
    undressHandle,
    type HandleFinding,
    type ProposalTag,
} from "./nameProposals";

const finding = (mediaId: string, text: string): HandleFinding => ({
    mediaId,
    text,
    textNorm: text.toLowerCase(),
});

const unknown = () => ({ known: false as const, near: [] });
const untagged = (): ProposalTag[] => [];

describe("handleOf", () => {
    it("reads the handle after a domain", () => {
        expect(handleOf("OnlyFans.com/LunaCorvid")).toEqual({
            domain: "onlyfans.com",
            handle: "LunaCorvid",
        });
        expect(handleOf("follow me fansly.com/@luna_corvid now")?.handle).toBe("luna_corvid");
    });

    it("skips a site's furniture and numbers in the path", () => {
        expect(handleOf("manyvids.com/Profile/1004/lunacorvid/Store")?.handle).toBe("lunacorvid");
    });

    it("refuses what is not a name", () => {
        expect(handleOf("no domain here")).toBeNull();
        expect(handleOf("x.com/ab1")).toBeNull();
        expect(handleOf("onlyfans.com/the")).toBeNull();
        expect(handleOf("onlyfans.com/anab")).toBeNull();
        expect(handleOf("site.com/12345")).toBeNull();
    });
});

describe("splitHandle", () => {
    it("splits where the handle says the words are", () => {
        expect(splitHandle("luna_corvid")).toBe("Luna Corvid");
        expect(splitHandle("luna.corvid")).toBe("Luna Corvid");
        expect(splitHandle("LunaCorvid")).toBe("Luna Corvid");
        expect(splitHandle("luna_corvid99")).toBe("Luna Corvid");
    });

    it("does not guess where a glued handle breaks", () => {
        expect(splitHandle("lunacorvid")).toBeNull();
        expect(splitHandle("LUNACORVID")).toBeNull();
    });

    it("does not split at a digit inside a word, nor keep a letter or the dressing", () => {
        expect(splitHandle("honeybunn3y")).toBeNull();
        expect(splitHandle("k8lyn096")).toBeNull();
        expect(splitHandle("SexLineV8")).toBe("Sex Line");
        expect(splitHandle("ZoeywgrVIP")).toBeNull();
        expect(splitHandle("TheElizabethDuff")).toBe("Elizabeth Duff");
        expect(splitHandle("Maso-brat33")).toBe("Maso Brat");
    });
});

describe("undressHandle", () => {
    it("takes the dressing off a handle", () => {
        expect(undressHandle("emilyrvip")).toBe("emilyr");
        expect(undressHandle("therealkaterina69")).toBe("katerina69");
        expect(undressHandle("julia_xxx")).toBe("julia");
        expect(undressHandle("bo_vip")).toBeNull();
        expect(undressHandle("lunacorvid")).toBeNull();
    });
});

describe("groupHandles", () => {
    it("proposes a handle read on two items, with its spellings and its misreadings", () => {
        const [proposal, ...rest] = groupHandles(
            [
                finding("a", "fansly.com/lunacorvid"),
                finding("b", "fansly.com/lunacorvid"),
                finding("c", "instagram.com/luna.corvid"),
                finding("d", "fansly.com/lunac0rvid"),
            ],
            unknown,
            untagged
        );

        expect(rest).toEqual([]);
        expect(proposal).toMatchObject({
            key: "lunacorvid",
            handle: "lunacorvid",
            itemCount: 4,
            domains: ["fansly.com", "instagram.com"],
            variants: [
                { text: "lunacorvid", itemCount: 2 },
                { text: "luna.corvid", itemCount: 1 },
            ],
            misreadings: [{ text: "lunac0rvid", itemCount: 1 }],
            misreadTextNorms: { lunac0rvid: ["fansly.com/lunac0rvid"] },
        });
        expect(proposal.textNorms.sort()).toEqual([
            "fansly.com/lunacorvid",
            "instagram.com/luna.corvid",
        ]);
    });

    it("keeps one letter's difference as two people", () => {
        const keys = groupHandles(
            [
                finding("a", "onlyfans.com/lyrafae"),
                finding("b", "onlyfans.com/lyrafae"),
                finding("c", "onlyfans.com/pyrafae"),
                finding("d", "onlyfans.com/pyrafae"),
            ],
            unknown,
            untagged
        ).map((proposal) => proposal.key);

        expect(keys.sort()).toEqual(["lyrafae", "pyrafae"]);
    });

    it("leaves out one item's worth, and marks what the vocabulary already knows", () => {
        expect(
            groupHandles(
                [
                    finding("a", "onlyfans.com/once"),
                    finding("b", "onlyfans.com/known_one"),
                    finding("c", "onlyfans.com/known_one"),
                ],
                (handle) => (handle === "known_one" ? { known: true } : unknown()),
                untagged
            ).map((proposal) => [proposal.key, proposal.known])
        ).toEqual([["knownone", true]]);
    });

    it("says which performers its items carry already", () => {
        const sable = { tagId: "sw", name: "Sable Wren", kind: "performer" };
        const [proposal] = groupHandles(
            [
                finding("a", "onlyfans.com/sablewren_x"),
                finding("b", "onlyfans.com/sablewren_x"),
                finding("c", "onlyfans.com/sablewren_x"),
            ],
            unknown,
            (mediaId) => (mediaId === "c" ? [] : [sable])
        );

        expect(proposal.coTags).toEqual([{ ...sable, itemCount: 2 }]);
        expect(likelyTag(proposal)).toMatchObject({ tagId: "sw" });
        expect(likelyTag({ ...proposal, itemCount: 5 })).toBeNull();
    });
});

describe("proposalNames", () => {
    it("offers the split name first, then every spelling read", () => {
        expect(
            proposalNames({
                handle: "luna_corvid",
                variants: [
                    { text: "luna_corvid", itemCount: 3 },
                    { text: "lunacorvid", itemCount: 1 },
                ],
            })
        ).toEqual(["Luna Corvid", "luna_corvid", "lunacorvid"]);
    });

    it("offers a handle that does not split without its dressing, last", () => {
        expect(
            proposalNames({ handle: "emilyrvip", variants: [{ text: "emilyrvip", itemCount: 2 }] })
        ).toEqual(["emilyrvip", "emilyr"]);
    });
});

describe("correctHandle", () => {
    it("replaces the misread handle and nothing else", () => {
        expect(correctHandle("Fansly.com/lunac0rvid", "lunac0rvid", "lunacorvid")).toBe(
            "Fansly.com/lunacorvid"
        );
    });
});

describe("handleKnown", () => {
    const matcher = buildTagMatcher([
        { tagId: "yui", name: "Yuiwoo" },
        { tagId: "ella", name: "ellalowe1" },
        { tagId: "jill", name: "Jill Kassidy" },
        { tagId: "lyra", name: "Lyra Fae" },
        { tagId: "away", name: "Coconey" },
    ]);
    const known = (handle: string) =>
        handleKnown(
            handle,
            matcher,
            (tagId) => tagId !== "away",
            (tagId) => ({ name: tagId, kind: "performer" })
        );

    it("knows a handle whose separators a glued name does not have", () => {
        expect(known("yui_woo")).toEqual({ known: true });
    });

    it("knows a handle that runs on past a name", () => {
        expect(known("jillkassidyy")).toEqual({ known: true });
    });

    it("knows a handle a name was coined from misread, the other way round", () => {
        expect(known("ellalowel")).toEqual({ known: true });
    });

    it("offers a name one letter away as near, not known", () => {
        expect(known("pyrafae")).toEqual({
            known: false,
            near: [{ tagId: "lyra", name: "lyra", kind: "performer", how: "letter" }],
        });
    });

    it("offers a name the handle is the start of as cut short", () => {
        expect(known("lyraf")).toEqual({
            known: false,
            near: [{ tagId: "lyra", name: "lyra", kind: "performer", how: "cut" }],
        });
        expect(known("jillkass")).toEqual({
            known: false,
            near: [{ tagId: "jill", name: "jill", kind: "performer", how: "cut" }],
        });
    });

    it("leaves out names of another room", () => {
        expect(known("coconeyx")).toEqual({ known: false, near: [] });
    });
});

describe("nearAlias", () => {
    it("says the alias a handle is near to, and nothing for the tag's own name", () => {
        const letter = { name: "Pyra Fae", how: "letter" as const };
        const cut = { name: "Pyra Fae", how: "cut" as const };

        expect(nearAlias("lunacorvit", letter, ["lunacorvid"])).toBe("lunacorvid");
        expect(nearAlias("pyrafaa", letter, ["lunacorvid"])).toBeNull();
        expect(nearAlias("lunaco", cut, ["lunacorvid"])).toBe("lunacorvid");
        expect(nearAlias("pyraf", cut, ["lunacorvid"])).toBeNull();
    });
});

describe("alreadyTagged", () => {
    const tag = { tagId: "a", name: "A", kind: "performer" };

    it("is a proposal whose every item carries where it would go", () => {
        expect(alreadyTagged({ itemCount: 7, coTags: [{ ...tag, itemCount: 7 }] })).toBe(true);
        expect(alreadyTagged({ itemCount: 7, coTags: [{ ...tag, itemCount: 6 }] })).toBe(false);
        expect(alreadyTagged({ itemCount: 7, coTags: [] })).toBe(false);
    });

    it("is never one that would name a mystery performer", () => {
        const mystery = { ...tag, unnamed: true, itemCount: 7 };

        expect(alreadyTagged({ itemCount: 7, coTags: [mystery] })).toBe(false);
    });
});

describe("itemsReadingHandle", () => {
    const finding = (mediaId: string, text: string) => ({
        mediaId,
        text,
        textNorm: text.toLowerCase(),
    });
    const findings = [
        finding("a", "onlyfans.com/lunacorvid"),
        finding("a", "fansly.com/Luna_Corvid"),
        finding("b", "onlyfans.com/lunac0rvid"),
        finding("c", "onlyfans.com/lunacorvidx"),
        finding("d", "lunacorvid on stage"),
        finding("e", "onlyfans.com/lunacorvid"),
    ];

    it("is the items of the handle's proposal, misreadings included", () => {
        const proposal = groupHandles(
            findings,
            () => ({ known: false, near: [] }),
            () => []
        ).find((row) => row.key === "lunacorvid");

        expect(itemsReadingHandle(findings, "lunacorvid")).toEqual(["a", "b", "e"]);
        expect(itemsReadingHandle(findings, "Luna.Corvid")).toEqual(proposal?.mediaIds);
    });

    it("finds nothing for an empty handle", () => {
        expect(itemsReadingHandle(findings, "__")).toEqual([]);
    });
});

describe("cut short and misread", () => {
    const tag = { tagId: "fm", name: "thefleshmechanic", kind: "source" };

    it("takes a handle cut short for the longer one, never as its name", () => {
        const proposals = groupHandles(
            [
                finding("a", "x.com/thefleshmechanic"),
                finding("b", "x.com/thefleshmechanic"),
                finding("c", "x.com/thefleshmechan"),
                finding("d", "x.com/thefleshmechan"),
                finding("e", "x.com/thefleshmechani"),
            ],
            unknown,
            untagged
        );

        expect(proposals.map((row) => [row.key, row.itemCount])).toEqual([["thefleshmechanic", 5]]);
        expect(proposals[0].misreadings.map((row) => row.text).sort()).toEqual([
            "thefleshmechan",
            "thefleshmechani",
        ]);
        expect(
            itemsReadingHandle([finding("c", "x.com/thefleshmechan")], "thefleshmechan")
        ).toEqual(["c"]);
    });

    it("keeps the start of two different handles, and one read more than the longer, apart", () => {
        const keys = groupHandles(
            [
                finding("a", "x.com/victoria"),
                finding("b", "x.com/victoria"),
                finding("c", "x.com/victoriarae"),
                finding("d", "x.com/victoriarae"),
                finding("e", "x.com/victoriajune"),
                finding("f", "x.com/victoriajune"),
                finding("g", "x.com/lunacorvid"),
                finding("h", "x.com/lunacorvid"),
                finding("i", "x.com/lunacorvid"),
                finding("j", "x.com/lunacorvidx"),
                finding("k", "x.com/lunacorvidx"),
            ],
            unknown,
            untagged
        ).map((row) => row.key);

        expect(keys.sort()).toEqual([
            "lunacorvid",
            "lunacorvidx",
            "victoria",
            "victoriajune",
            "victoriarae",
        ]);
    });

    it("knows a misreading whose every item carries the name it misreads", () => {
        const near = () => ({
            known: false as const,
            near: [{ ...tag, how: "cut" as const }],
        });
        const read = [finding("a", "x.com/thefleshmech"), finding("b", "x.com/thefleshmech")];

        expect(groupHandles(read, near, () => [tag])[0].known).toBe(true);
        expect(groupHandles(read, near, (id) => (id === "a" ? [tag] : []))[0].known).toBe(false);
    });
});
