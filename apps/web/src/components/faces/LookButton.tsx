"use client";

import { useState } from "react";
import { Anchor, Drawer, Popover } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import type { FaceReviewFace } from "@private-stock/core";

import { useCloseOnBack } from "@/lib/useCloseOnBack";

import { FacePeek } from "./FacePeek";
import type { TickState } from "./faceControls";
import { FullFrame } from "./FullFrame";
import { useWhoIsThisAt } from "./WhoIsThis";

/**
 * "Look" (§5f "A person in a video"): the frame a face was found in, its file, the same person's
 * other moments, the performer they may be from other items, and from there "Play it here", the
 * full frame from the original — for a watermark — and "Who is this?" at that moment. A popover
 * over the list; on a phone a sheet from the foot of the screen, which a popover could run off.
 * Back closes it; so does a tap anywhere in it but a control.
 *
 * What it opens — the full frame, Who is this? — is held here, outside the look, so closing the
 * look as they open does not take them with it.
 */
export const LookButton: React.FC<{
    face: FaceReviewFace;
    others: FaceReviewFace[];
    /** The closer look's them / not them / unsure, where those are what is being said. */
    peekState?: { state: TickState; threeWay: boolean; onSet: (state: TickState) => void };
    onPlay: (face: FaceReviewFace) => void;
    /** The performer it may be: their face from other items is shown to compare. */
    compare?: { tagId: string; name: string };
    /** A line more about the match, shown in the look. */
    note?: string;
}> = ({ face, others, peekState, onPlay, compare, note }) => {
    const isPhone = useMediaQuery("(max-width: 48em)");
    const [peeking, setPeeking] = useState(false);
    const [whole, setWhole] = useState<FaceReviewFace | null>(null);
    const who = useWhoIsThisAt();

    useCloseOnBack(peeking, () => setPeeking(false));

    /** A tap on the picture, or anywhere but a control, closes it. */
    const closeOnTap = (event: React.MouseEvent) => {
        if (!(event.target as Element).closest("button, a, input, label, [role='radiogroup']")) {
            setPeeking(false);
        }
    };

    const peek = (
        <FacePeek
            others={others}
            face={face}
            state={peekState?.state}
            threeWay={peekState?.threeWay ?? false}
            onSet={peekState?.onSet}
            compare={compare}
            note={note}
            fill={isPhone}
            onPlay={() => {
                setPeeking(false);
                onPlay(face);
            }}
            onWhole={() => {
                setPeeking(false);
                setWhole(face);
            }}
            onWho={() => {
                setPeeking(false);
                who.ask(face);
            }}
        />
    );

    const target = (
        <Anchor
            component="button"
            type="button"
            size="xs"
            c="dimmed"
            onClick={() => setPeeking((open) => !open)}
            style={{ minHeight: 44, minWidth: 44 }}
        >
            Look
        </Anchor>
    );

    return (
        <>
            {isPhone ? (
                <>
                    {target}
                    <Drawer
                        opened={peeking}
                        onClose={() => setPeeking(false)}
                        position="bottom"
                        size="auto"
                        withCloseButton={false}
                        padding="sm"
                        styles={{ content: { maxHeight: "90dvh" } }}
                    >
                        <div onClick={closeOnTap}>{peek}</div>
                    </Drawer>
                </>
            ) : (
                <Popover
                    opened={peeking}
                    onChange={setPeeking}
                    position="bottom"
                    withArrow
                    shadow="md"
                    withinPortal
                >
                    <Popover.Target>{target}</Popover.Target>
                    <Popover.Dropdown onClick={closeOnTap}>{peek}</Popover.Dropdown>
                </Popover>
            )}
            <FullFrame face={whole} onClose={() => setWhole(null)} />
            {who.dialogue}
        </>
    );
};
