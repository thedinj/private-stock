"use client";

import { useQuery } from "@tanstack/react-query";

import { QuickTag, type QuickTagField } from "@/components/media/QuickTag";
import type { AnyTagChoice } from "@/components/tags/AnyTagInput";
import { mediaDetailQuery } from "@/lib/api/media";

/**
 * The viewer's tag box over the tasting (§14 "Hotkeys", `QuickTag`).
 *
 * The tasting holds tiles, so the item's tags are read when a box is first opened on it. The box
 * does not wait for them: they only mark what is already on the item, and what is typed straight
 * after the key has to land in it.
 */
export const TastingTag: React.FC<{
    mediaId: string;
    field: QuickTagField | null;
    onClose: () => void;
    onSaid: (state: "saved" | "failed", text: string) => void;
    onAdded: (choice: AnyTagChoice) => void;
}> = ({ mediaId, ...box }) => {
    const { data } = useQuery(mediaDetailQuery(mediaId));

    return <QuickTag mediaId={mediaId} tags={data?.tags ?? []} {...box} />;
};
