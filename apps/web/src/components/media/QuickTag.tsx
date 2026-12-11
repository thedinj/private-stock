"use client";

import { useEffect, useMemo, useState } from "react";
import { Box, Modal } from "@mantine/core";

import type { MediaTag, TagScope } from "@private-stock/core";

import { useAuth } from "@/lib/api/AuthProvider";
import { useItemFacetTags } from "@/lib/api/itemTags";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { saveLastTag } from "@/lib/lastTag";
import { useCloseOnBack } from "@/lib/useCloseOnBack";
import { useKeepEscape } from "@/lib/useKeepEscape";
import { fieldTitle, type ViewerField } from "@/lib/viewerKeys";
import { AnyTagInput, choiceKey, type AnyTagChoice } from "@/components/tags/AnyTagInput";
import { TagNameInput } from "@/components/tags/TagNameInput";

/**
 * A tag added without leaving the picture (§14 "Hotkeys").
 *
 * `w`, `o`, `t` and Shift+`t` go to the boxes under the stage -- which a full screen does not
 * draw, so there they used to leave it first. Over a full screen they open this instead: the one
 * box, over the picture, with the film paused while it is up (the page's part). `e` opens the box
 * for any kind (`AnyTagInput`), on a full screen or not, since the page has no box like it.
 *
 * **Enter adds and closes.** One name per opening: the press that opened it opens it again for a
 * second. Enter on an empty box closes it too, so Enter is always the way out; Escape works as
 * well, in one press, and leaves the full screen as it was (`useKeepEscape`).
 *
 * The writes are the item page's boxes' own (`useItemFacetTags`), in the same queue per box, so a
 * name added here and one added below cannot overtake each other. Mounted for as long as the item
 * is, closed or not, so a failure that comes back after the box has gone is still said -- over the
 * picture, by the page.
 */

/** Which box opens: one facet's, or the one for any. */
export type QuickTagField = Exclude<ViewerField, "note"> | "any";

interface QuickTagProps {
    mediaId: string;
    tags: MediaTag[];
    /** Open on this box, or closed. */
    field: QuickTagField | null;
    onClose: () => void;
    /** Said over the picture: a name on its way, or a write that failed. */
    onSaid: (state: "saved" | "failed", text: string) => void;
    /** A name the item did not have was sent. */
    onAdded?: (choice: AnyTagChoice) => void;
}

const BOX_OF: Record<Exclude<QuickTagField, "any">, { kind: string; scope: TagScope }> = {
    performer: { kind: "performer", scope: "public" },
    source: { kind: "source", scope: "public" },
    tag: { kind: "tag", scope: "public" },
    privateTag: { kind: "tag", scope: "private" },
};

const savedIn = (tags: MediaTag[], kind: string, scope: TagScope): MediaTag[] =>
    tags.filter((tag) => tag.kind === kind && tag.private === (scope === "private"));

export const QuickTag: React.FC<QuickTagProps> = ({
    mediaId,
    tags,
    field,
    onClose,
    onSaid,
    onAdded,
}) => {
    const userId = useAuth().user?.id ?? "";
    // A phone's Back closes it, rather than leaving the item under it (§14).
    useCloseOnBack(field !== null, onClose);
    useKeepEscape(field !== null);

    // One writer per box, by name: a hook cannot be called in a loop.
    const performer = useItemFacetTags(
        mediaId,
        "performer",
        "public",
        savedIn(tags, "performer", "public")
    );
    const source = useItemFacetTags(mediaId, "source", "public", savedIn(tags, "source", "public"));
    const tag = useItemFacetTags(mediaId, "tag", "public", savedIn(tags, "tag", "public"));
    const privateTag = useItemFacetTags(mediaId, "tag", "private", savedIn(tags, "tag", "private"));

    const writers = { performer, source, tag, privateTag };
    const writerFor = (kind: string, scope: TagScope) =>
        kind === "performer"
            ? performer
            : kind === "source"
              ? source
              : scope === "private"
                ? privateTag
                : tag;

    // A failure comes back after the box has closed: it is said over the picture.
    const failed = performer.error ?? source.error ?? tag.error ?? privateTag.error;

    useEffect(() => {
        if (failed) onSaid("failed", failed);
        // Said when a failure arrives, not when the page hands down a new callback.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [failed]);

    const present = useMemo(
        () =>
            new Set([
                ...performer.chips.map((chip) => choiceKey("performer", "public", chip.name)),
                ...source.chips.map((chip) => choiceKey("source", "public", chip.name)),
                ...tag.chips.map((chip) => choiceKey("tag", "public", chip.name)),
                ...privateTag.chips.map((chip) => choiceKey("tag", "private", chip.name)),
            ]),
        [performer.chips, source.chips, tag.chips, privateTag.chips]
    );

    const add = ({ kind, scope, name }: AnyTagChoice) => {
        // Already on it: nothing is sent, and "Tagged" would say otherwise.
        const had = present.has(choiceKey(kind, scope, name));
        const said = had ? "Already tagged" : "Tagged";

        writerFor(kind, scope).add(name);
        saveLastTag(kind, scope, userId, name);
        if (!had) onAdded?.({ kind, scope, name });
        onSaid(
            "saved",
            `${said} ${name} (${scope === "private" ? "private " : ""}${facetLabel(kind).toLowerCase()})`
        );
        onClose();
    };

    const [search, setSearch] = useState("");

    // Each opening starts from an empty box.
    useEffect(() => {
        if (field === null) setSearch("");
    }, [field]);

    const title =
        field === null ? "" : field === "any" ? "Any tag" : fieldTitle(field, facetLabelPlural);

    const box = field && field !== "any" ? BOX_OF[field] : null;

    return (
        <Modal
            opened={field !== null}
            onClose={onClose}
            title={title}
            size="lg"
            // Over the stage and under nothing: the picture stays in view either side of it.
            yOffset="8dvh"
        >
            {/* Escape closes it in one press, whatever is typed or showing. Left to Mantine, the
                suggestion list took the press -- and kept taking it, since the box reopens its
                list -- so the dialogue never heard it. */}
            <Box
                onKeyDownCapture={(event) => {
                    if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        onClose();
                    }
                }}
            >
                {field === "any" && (
                    <AnyTagInput present={present} onChoose={add} onEmptyEnter={onClose} />
                )}

                {box && field && field !== "any" && (
                    <Box
                        onKeyDownCapture={(event) => {
                            if (event.key === "Enter" && search.trim() === "") {
                                event.preventDefault();
                                onClose();
                            }
                        }}
                    >
                        <TagNameInput
                            data-autofocus
                            kind={box.kind}
                            scope={box.scope}
                            value={[]}
                            present={writers[field].chips.map((chip) => chip.name)}
                            placeholder={
                                box.scope === "private"
                                    ? `Add a private ${facetLabel(box.kind).toLowerCase()}…`
                                    : `Add a ${facetLabel(box.kind).toLowerCase()}…`
                            }
                            // Escape or a click away must not add what was half typed.
                            acceptValueOnBlur={false}
                            searchValue={search}
                            onSearchChange={setSearch}
                            onChange={(next) => {
                                const name = next.at(-1);

                                if (name) add({ ...box, name });
                            }}
                        />
                    </Box>
                )}
            </Box>
        </Modal>
    );
};
