"use client";

import { useState } from "react";
import { Box, Button, Group, Loader, Modal, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import type { FaceReviewFace } from "@private-stock/core";

import { formatTimecode } from "@/lib/timecode";
import { useCloseOnBack } from "@/lib/useCloseOnBack";

import { FileName } from "./FileName";

/**
 * The moment a face was seen, whole and large (§5f "A person in a video"): read from the original
 * rather than cut from the sprite sheet a card is drawn from, which is too small to read a
 * watermark or a caption by. Fitted to the screen first; "Actual size" shows it pixel for pixel to
 * scroll around, and a pinch zooms on a phone.
 */
export const FullFrame: React.FC<{ face: FaceReviewFace | null; onClose: () => void }> = ({
    face,
    onClose,
}) => {
    const narrow = useMediaQuery("(max-width: 48em)");
    const [actual, setActual] = useState(false);
    const [loaded, setLoaded] = useState<string | null>(null);
    const src = face
        ? `/api/media/${encodeURIComponent(face.mediaId)}/still${
              face.kind === "video" ? `?at=${Math.round(face.atMs ?? 0)}` : ""
          }`
        : "";

    useCloseOnBack(face !== null, onClose);

    return (
        <Modal
            opened={face !== null}
            onClose={() => {
                setActual(false);
                onClose();
            }}
            size="90rem"
            fullScreen={narrow}
            removeScrollProps={{ allowPinchZoom: true }}
            title={face ? <FileName mediaId={face.mediaId} /> : "The frame"}
        >
            {face && (
                <Stack gap="xs">
                    <Group gap="sm" justify="space-between" wrap="wrap">
                        <Text size="xs" c="dimmed">
                            {face.kind === "video"
                                ? `At ${formatTimecode(face.atMs ?? 0)}, from the original`
                                : "The photograph, from the original"}
                        </Text>
                        <Button
                            variant="default"
                            h={44}
                            onClick={() => setActual((current) => !current)}
                        >
                            {actual ? "Fit to screen" : "Actual size"}
                        </Button>
                    </Group>
                    <Box
                        style={{
                            overflow: actual ? "auto" : "hidden",
                            maxHeight: narrow ? "calc(100dvh - 160px)" : "75vh",
                            borderRadius: 6,
                            background: "var(--ps-well)",
                            textAlign: "center",
                        }}
                    >
                        {loaded !== src && (
                            <Group justify="center" p="md">
                                <Loader size="sm" />
                            </Group>
                        )}
                        {/* eslint-disable-next-line @next/next/no-img-element -- a frame read from the original */}
                        <img
                            src={src}
                            alt="The frame the face was seen in"
                            onLoad={() => setLoaded(src)}
                            style={
                                actual
                                    ? { maxWidth: "none", display: "block" }
                                    : {
                                          maxWidth: "100%",
                                          maxHeight: narrow ? "calc(100dvh - 160px)" : "75vh",
                                          objectFit: "contain",
                                          display: loaded === src ? "inline-block" : "none",
                                      }
                            }
                        />
                    </Box>
                </Stack>
            )}
        </Modal>
    );
};
