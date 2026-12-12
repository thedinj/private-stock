"use client";

import { useEffect, useRef, useState } from "react";
import { Box, Button, FileButton, Group, Loader, Stack, Text } from "@mantine/core";

import { Asked, pictureOfFile, type Picture } from "@/components/faces/WhoIsThis";
import { SomebodyGlyph } from "@/components/media/Glyph";
import { useStartUploadedFaceSearch } from "@/lib/api/faces";
import { TOUCH_TARGET } from "@/theme";

/**
 * Who is in this picture? (§14k "Utilities"): a picture from your device — chosen, dropped or
 * pasted — searched for across the library's faces as "Who is this?" searches a frame (§5f), and
 * answered read-only. The page redraws it as a JPEG before it is sent, which is also the picture
 * shown while the worker reads it. The search is kept on this page only: leaving it, or choosing
 * another picture, starts over.
 */

/** What is being asked: the picture drawn, its upload, and the search once it exists. */
interface Asking {
    picture: Picture;
    upload: Blob;
    searchId: string | null;
}

/** The first picture among what was dropped or pasted. */
const pictureIn = (files: FileList | null | undefined): File | null =>
    [...(files ?? [])].find((file) => file.type.startsWith("image/")) ?? null;

export const FacesInPicture: React.FC = () => {
    const start = useStartUploadedFaceSearch();
    const [asking, setAsking] = useState<Asking | null>(null);
    const [chosen, setChosen] = useState<number | null>(null);
    const [drawing, setDrawing] = useState(false);
    const [unreadable, setUnreadable] = useState(false);
    const [over, setOver] = useState(false);
    /** Which choice is current: an answer for one since replaced is dropped. */
    const current = useRef(0);

    const send = (upload: Blob, mine: number) =>
        start.mutate(upload, {
            onSuccess: (search) => {
                if (mine !== current.current) return;

                setAsking((now) => now && { ...now, searchId: search.id });
            },
        });

    const choose = async (file: File | null) => {
        if (!file) return;

        const mine = ++current.current;

        start.reset();
        setChosen(null);
        setUnreadable(false);
        setAsking(null);
        setDrawing(true);

        const drawn = await pictureOfFile(file);

        if (mine !== current.current) return;

        setDrawing(false);

        if (!drawn) {
            setUnreadable(true);

            return;
        }

        setAsking({ ...drawn, searchId: null });
        send(drawn.upload, mine);
    };

    // A picture pasted anywhere on the page is asked about: nothing else here takes one, and the
    // search box above takes only text. Through a ref, so the listener is added once.
    const chooseRef = useRef(choose);
    chooseRef.current = choose;

    useEffect(() => {
        const onPaste = (event: ClipboardEvent) => {
            const file = pictureIn(event.clipboardData?.files);

            if (file) {
                event.preventDefault();
                void chooseRef.current(file);
            }
        };

        document.addEventListener("paste", onPaste);

        return () => document.removeEventListener("paste", onPaste);
    }, []);

    const chooser = (
        <FileButton onChange={(file) => void choose(file)} accept="image/*">
            {(props) => (
                <Button
                    {...props}
                    variant={asking ? "default" : "filled"}
                    color={asking ? undefined : "brass"}
                    h={TOUCH_TARGET}
                    leftSection={<SomebodyGlyph size={16} />}
                >
                    {asking ? "Choose another picture" : "Choose a picture"}
                </Button>
            )}
        </FileButton>
    );

    return (
        <Stack gap="md">
            <Box
                onDragOver={(event) => {
                    event.preventDefault();
                    setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={(event) => {
                    event.preventDefault();
                    setOver(false);
                    void choose(pictureIn(event.dataTransfer.files));
                }}
                p="md"
                style={{
                    borderRadius: 8,
                    border: `1px dashed ${
                        over ? "var(--mantine-color-brass-5)" : "var(--mantine-color-dark-3)"
                    }`,
                    background: over ? "var(--ps-well)" : undefined,
                }}
            >
                <Group gap="sm" justify="center" wrap="wrap">
                    {chooser}
                    <Text size="sm" c="dimmed" visibleFrom="sm">
                        or drop or paste one here
                    </Text>
                </Group>
            </Box>

            {drawing && (
                <Group gap="sm" justify="center">
                    <Loader size="sm" />
                    <Text size="sm" c="dimmed">
                        Opening the picture…
                    </Text>
                </Group>
            )}

            {unreadable && (
                <Text size="sm" c="oxblood" ta="center">
                    This browser cannot open that picture. Try a JPEG or PNG.
                </Text>
            )}

            {asking && (
                <Asked
                    key={asking.searchId ?? "starting"}
                    searchId={asking.searchId}
                    picture={asking.picture}
                    chosen={chosen}
                    onChoose={setChosen}
                    failedToStart={start.isError ? start.error.message : null}
                    onRetry={() => send(asking.upload, current.current)}
                    atMs={null}
                    readOnly
                />
            )}
        </Stack>
    );
};
