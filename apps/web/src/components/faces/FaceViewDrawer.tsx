"use client";

import Link from "next/link";
import { Button, Text } from "@mantine/core";

import type { FaceReviewFace } from "@private-stock/core";

import { ReviewDrawer } from "@/components/media/ReviewDrawer";
import { itemHref } from "@/lib/lookMoment";

import { FileName } from "./FileName";

/** A second before the face, so it is seen arriving. */
const LEAD_MS = 1_000;

/**
 * An item played beside the review rather than instead of it (§5f "Checking faces quickly"):
 * for the face a closer look could not settle. Closing it returns to the row as it was — the
 * ticks are the list's, not this drawer's. "Open the full item" leaves the review; the ticks are
 * kept for the visit, so coming back finds them.
 */
export const FaceViewDrawer: React.FC<{
    face: FaceReviewFace | null;
    onClose: () => void;
    /** What is kept while it plays; a review's ticks unless said otherwise. */
    note?: string;
}> = ({ face, onClose, note = "Your ticks stay as they are while you look." }) => {
    const item = face && { mediaId: face.mediaId, kind: face.kind, durationMs: null };

    return (
        <ReviewDrawer
            item={item}
            startAtMs={Math.max(0, (face?.atMs ?? 0) - LEAD_MS)}
            onClose={onClose}
            // The file it is, named: the title can be a scraped one.
            title={face ? <FileName mediaId={face.mediaId} /> : "The item"}
            alt="The item"
        >
            <Text size="xs" c="dimmed">
                {note}
            </Text>
            {face && (
                <Button
                    component={Link}
                    href={itemHref(face.mediaId, face.atMs)}
                    prefetch={false}
                    variant="subtle"
                    color="gray"
                    style={{ alignSelf: "flex-start" }}
                >
                    Open the full item
                </Button>
            )}
        </ReviewDrawer>
    );
};
