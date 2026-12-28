"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Box, Button, Group, Loader, Modal, Paper, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import {
    FACE_UPLOAD_WIDTH,
    matchStrength,
    type FaceCrop,
    type FaceReviewFace,
    type FaceSearch,
    type FaceSearchName,
    type FaceStanding,
} from "@private-stock/core";

import { FaceCropView } from "@/components/faces/FaceCropView";
import { FaceViewDrawer } from "@/components/faces/FaceViewDrawer";
import { MARKS, PersonCardView } from "@/components/faces/PersonCardView";
import { CardRows, PerformerLink, STRENGTH_LABEL } from "@/components/faces/ReviewParts";
import { NameBox, type TickState } from "@/components/faces/faceControls";
import classes from "@/components/review/Review.module.scss";
import {
    useFaceSearch,
    useFaceSearchMatches,
    useNameFromSearch,
    useStartFaceSearch,
} from "@/lib/api/faces";
import { faceSquare } from "@/lib/faceSquare";
import { offeredNames } from "@/lib/offeredNames";
import { parseAtParam } from "@/lib/resumePoint";
import { formatTimecode } from "@/lib/timecode";
import { useCloseOnBack } from "@/lib/useCloseOnBack";
import { TOUCH_TARGET } from "@/theme";

/**
 * Who is this? (§5f "Who is this?"): the frame on screen, its faces, and for the one chosen the
 * items across the library whose faces are most like it — "I know I've seen this person before;
 * where?" The video stops on the frame; the worker reads that frame from the original, which takes
 * some seconds, while the picture already shows what is being asked about. A photograph is asked
 * about whole — it has no moment — and read from its original too, not the cover the stage read.
 *
 * **A moment of null is a photograph** throughout: `atMs` is what tells the two apart here.
 *
 * **Candidates are examined in place.** A tap opens the closer look over the card — the frame the
 * face was seen in and the same person's other moments there — and "Play it here" plays the item
 * beside the results. Leaving for an item is still one step away, and does not lose the search:
 * it is in the page's address (`who`, `whoFace`), so Back from that item reopens it as it was.
 *
 * **A picture somebody uploads** (§14k "Utilities") is asked about the same way, by anybody, and
 * answered read-only: the matches, and who it most likely is, with nothing to name.
 */

const BOX = "var(--mantine-color-brass-4)";

/** How wide the frame is kept to show while it is read: a picture to point at, not to study. */
const PICTURE_WIDTH = 1280;

/** The frame on screen, as the browser drew it. */
export interface Picture {
    url: string;
    width: number;
    height: number;
}

/**
 * What `source` is showing, drawn small enough to keep, or null when it cannot be had: nothing
 * decoded yet, or a picture the browser will not let a page read back.
 */
const drawPicture = (
    source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    sourceWidth: number,
    sourceHeight: number
): Picture | null => {
    if (sourceWidth === 0 || sourceHeight === 0) return null;

    const scale = Math.min(1, PICTURE_WIDTH / sourceWidth);
    const canvas = document.createElement("canvas");

    canvas.width = Math.round(sourceWidth * scale);
    canvas.height = Math.round(sourceHeight * scale);

    try {
        canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);

        return {
            url: canvas.toDataURL("image/jpeg", 0.85),
            width: canvas.width,
            height: canvas.height,
        };
    } catch {
        return null;
    }
};

/** The frame the video is showing. */
const pictureOfVideo = (video: HTMLVideoElement | null): Picture | null =>
    video ? drawPicture(video, video.videoWidth, video.videoHeight) : null;

/**
 * The photograph, as the browser draws it. The stage has already loaded it, so this is a cache
 * read and a decode; a format the browser cannot show leaves the search with numbers only.
 */
const pictureOfPhoto = (src: string | null): Promise<Picture | null> =>
    new Promise((resolve) => {
        if (!src) {
            resolve(null);

            return;
        }

        const image = new Image();

        image.onload = () => resolve(drawPicture(image, image.naturalWidth, image.naturalHeight));
        image.onerror = () => resolve(null);
        image.src = src;
    });

/**
 * A picture somebody chose from their device (§14k "Utilities"): what is sent, redrawn as a JPEG at
 * the width the worker reads a frame at — so whatever format the browser can show is asked about,
 * and the server decodes only JPEG — and what is shown while it is read. Null for a file the
 * browser cannot draw.
 */
export const pictureOfFile = async (
    file: File
): Promise<{ upload: Blob; picture: Picture } | null> => {
    let bitmap: ImageBitmap;

    try {
        bitmap = await createImageBitmap(file);
    } catch {
        return null;
    }

    try {
        const scale = Math.min(1, FACE_UPLOAD_WIDTH / bitmap.width);
        const canvas = document.createElement("canvas");

        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);

        const context = canvas.getContext("2d");

        if (!context || canvas.width === 0 || canvas.height === 0) return null;

        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

        const upload = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/jpeg", 0.92)
        );
        const picture = drawPicture(canvas, canvas.width, canvas.height);

        return upload && picture ? { upload, picture } : null;
    } finally {
        bitmap.close();
    }
};

/**
 * The frame, kept for the visit so that Back from an item a search found shows it again. Session
 * storage, a convenience: without it the search comes back with its faces as numbers only.
 */
const pictureKey = (searchId: string) => `ps:whoIsThis:${searchId}`;

const keepPicture = (searchId: string, picture: Picture | null): void => {
    if (!picture) return;

    try {
        sessionStorage.setItem(pictureKey(searchId), JSON.stringify(picture));
    } catch {
        // Full, or refused: the search still works without it.
    }
};

const keptPicture = (searchId: string): Picture | null => {
    try {
        const kept = sessionStorage.getItem(pictureKey(searchId));

        return kept ? (JSON.parse(kept) as Picture) : null;
    } catch {
        return null;
    }
};

/** What a face's box says after its number: who it is known as here, or that it is new. */
const standingWord = (standing: FaceStanding | null): string | null =>
    standing === null
        ? null
        : standing.state === "new"
          ? "New"
          : (standing.performer?.name ?? null);

/** The faces found, boxed and numbered on the frame; each box chooses its face. */
const FramePicture: React.FC<{
    picture: Picture;
    faces: FaceSearch["faces"];
    selected: number | null;
    onSelect: (index: number) => void;
}> = ({ picture, faces, selected, onSelect }) => (
    <Box pos="relative" style={{ display: "inline-block", maxWidth: "100%", lineHeight: 0 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a picture drawn in the browser */}
        <img
            src={picture.url}
            alt="The frame asked about"
            style={{
                display: "block",
                maxWidth: "100%",
                maxHeight: "45dvh",
                width: "auto",
                height: "auto",
                borderRadius: 6,
            }}
        />
        {faces.map((face, index) => (
            <Box
                key={index}
                component="button"
                type="button"
                aria-label={[`Face ${index + 1}`, standingWord(face.standing)]
                    .filter(Boolean)
                    .join(", ")}
                aria-pressed={selected === index}
                onClick={() => onSelect(index)}
                style={{
                    position: "absolute",
                    left: `${face.x * 100}%`,
                    top: `${face.y * 100}%`,
                    width: `${face.w * 100}%`,
                    height: `${face.h * 100}%`,
                    padding: 0,
                    cursor: "pointer",
                    background: "transparent",
                    border: `${selected === index ? 3 : 2}px solid ${BOX}`,
                    borderRadius: 4,
                    opacity: selected === null || selected === index ? 1 : 0.5,
                    boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.6)",
                }}
            >
                <Text
                    component="span"
                    size="xs"
                    fw={700}
                    style={{
                        position: "absolute",
                        left: -2,
                        top: -2,
                        transform: "translateY(-100%)",
                        padding: "0 6px",
                        lineHeight: "18px",
                        borderRadius: 4,
                        background: BOX,
                        color: "#0d0a08",
                        whiteSpace: "nowrap",
                    }}
                >
                    {[index + 1, standingWord(face.standing)].filter(Boolean).join(" · ")}
                </Text>
            </Box>
        ))}
    </Box>
);

/**
 * The face being compared with, held at the top while the results scroll under it, and the others
 * on the frame to switch to.
 */
const Comparing: React.FC<{
    picture: Picture | null;
    faces: FaceSearch["faces"];
    selected: number | null;
    onSelect: (index: number) => void;
}> = ({ picture, faces, selected, onSelect }) => {
    const face = selected === null ? null : faces[selected];

    return (
        <Group
            gap="sm"
            justify="center"
            py="xs"
            style={{
                position: "sticky",
                top: 0,
                zIndex: 2,
                background: "var(--ps-surface)",
            }}
        >
            {face && picture && (
                <FaceCropView
                    crop={{
                        url: picture.url,
                        rect: faceSquare(face, picture.width, picture.height),
                        frame: faceSquare(face, picture.width, picture.height),
                    }}
                    size={56}
                />
            )}
            {faces.length > 1 && (
                <>
                    <Text size="sm" c="dimmed">
                        {selected === null ? "Which face?" : "Face"}
                    </Text>
                    {faces.map((_, index) => (
                        <Button
                            key={index}
                            h={44}
                            miw={44}
                            px="sm"
                            variant={selected === index ? "filled" : "default"}
                            color={selected === index ? "brass" : undefined}
                            onClick={() => onSelect(index)}
                        >
                            {index + 1}
                        </Button>
                    ))}
                </>
            )}
        </Group>
    );
};

/** What is said of a candidate: nothing yet, that they are the person, or that they are not. */
type Said = "open" | "them" | "notThem";

/** A press moves on: nothing said, them, not them, and back to nothing said. */
const NEXT_SAID: Record<Said, Said> = { open: "them", them: "notThem", notThem: "open" };

/** The closer look's switch says the same three things in its own words. */
const TICK_OF: Record<Said, TickState> = { open: "unsure", them: "in", notThem: "out" };
const SAID_OF: Record<TickState, Said> = { unsure: "open", in: "them", out: "notThem" };

/** Who face `index` of a search was named as, kept for the visit: one search names one person. */
const namedKey = (searchId: string, index: number) => `ps:whoIsThis:${searchId}:${index}:named`;

const keptNamed = (searchId: string, index: number): { tagId: string; name: string } | null => {
    try {
        const kept = sessionStorage.getItem(namedKey(searchId, index));

        return kept ? (JSON.parse(kept) as { tagId: string; name: string }) : null;
    } catch {
        return null;
    }
};

const items = (n: number): string => `${n} ${n === 1 ? "item" : "items"}`;

/** The item asked from, as the cards and the save line call it. */
const sourceNoun = (atMs: number | null): string => (atMs === null ? "photo" : "video");

const CARD = 96;

/** The item asked from: always tagged, so a card that says so and takes no press. */
const SourceCard: React.FC<{ crop: FaceCrop | null; atMs: number | null }> = ({ crop, atMs }) => (
    <Paper withBorder radius="md" p={4}>
        <Group gap="sm" wrap="nowrap">
            <Box
                pos="relative"
                style={{
                    flex: "0 0 auto",
                    borderRadius: 8,
                    padding: 2,
                    outline: "2px solid var(--mantine-color-brass-6)",
                }}
            >
                {crop ? (
                    <FaceCropView crop={crop} size={CARD} />
                ) : (
                    <Box
                        w={CARD}
                        h={CARD}
                        style={{ borderRadius: 6, background: "var(--ps-well)" }}
                    />
                )}
                <Box
                    aria-hidden
                    style={{
                        position: "absolute",
                        right: 6,
                        top: 6,
                        width: 24,
                        height: 24,
                        borderRadius: 12,
                        display: "grid",
                        placeItems: "center",
                        fontSize: 13,
                        fontWeight: 700,
                        color: MARKS.them.ink,
                        background: MARKS.them.color,
                    }}
                >
                    {MARKS.them.symbol}
                </Box>
            </Box>
            <Stack gap={2} style={{ minWidth: 0 }}>
                <Text size="sm" fw={500}>
                    {atMs === null ? "This photo" : `This video, at ${formatTimecode(atMs)}`}
                </Text>
                <Text size="xs" c="dimmed">
                    Always tagged with whoever you name
                </Text>
            </Stack>
        </Group>
    </Paper>
);

/**
 * What the item asked from has the face as (§5f "A face the scan missed"): new to it, so that saying
 * who they are adds it; or the person there it is taken for, shown beside, with a way to say it is
 * somebody else — faces in one video are matched loosely, and naming confirms that person's.
 */
const Standing: React.FC<{
    standing: FaceStanding;
    noun: string;
    notSame: boolean;
    onNotSame: (notSame: boolean) => void;
}> = ({ standing, noun, notSame, onNotSame }) => {
    if (standing.state === "new") {
        return <Text size="sm">New to this {noun}. Saying who they are adds the face to it.</Text>;
    }

    const who = standing.performer?.name;

    if (standing.added) {
        return (
            <Text size="sm">
                You added this face to this {noun}
                {who ? `, as ${who}` : ""}.
            </Text>
        );
    }

    const { shown } = standing;
    const when =
        shown?.kind === "video" && shown.atMs !== null ? ` at ${formatTimecode(shown.atMs)}` : "";

    return (
        <Group gap="sm" wrap="nowrap" align="center">
            {shown && <FaceCropView crop={shown.crop} size={56} />}
            <Stack gap={2} align="flex-start" style={{ minWidth: 0 }}>
                <Text size="sm">
                    {notSame
                        ? `Not the person seen${when}. Saying who they are adds a new face to this ${noun}.`
                        : `Taken for ${who ?? "somebody"} seen${when} in this ${noun}.`}
                </Text>
                <Button
                    size="compact-sm"
                    variant="default"
                    h={TOUCH_TARGET}
                    onClick={() => onNotSame(!notSame)}
                >
                    {notSame ? "The same person after all" : "Not the same person"}
                </Button>
            </Stack>
        </Group>
    );
};

/** A name that says who the face is, at one press: in the bar, and on each card. */
const NameButton: React.FC<{
    name: string;
    /** What else is said of them, after the name. */
    why?: string;
    disabled: boolean;
    onName: () => void;
}> = ({ name, why, disabled, onName }) => {
    const coarse = useMediaQuery("(pointer: coarse)") ?? false;

    return (
        <Button
            size="compact-sm"
            variant="light"
            color="brass"
            maw="100%"
            className={coarse ? classes.wrapButton : undefined}
            disabled={disabled}
            onClick={onName}
            title={`This is ${name}`}
        >
            {why ? `${name} · ${why}` : name}
        </Button>
    );
};

/**
 * The items whose faces are most like the one chosen, best first, each looked at in place — and
 * saying who the person is: the item asked from always, and each candidate pressed as them. One
 * search names one person: after the first save the name is fixed, and later saves add to it.
 */
const Matches: React.FC<{
    searchId: string;
    index: number;
    sourceCrop: FaceCrop | null;
    atMs: number | null;
    standing: FaceStanding | null;
    onNamed?: (performer: { tagId: string; name: string }) => void;
}> = ({ searchId, index, sourceCrop, atMs, standing, onNamed }) => {
    const { data, isPending, isError, error } = useFaceSearchMatches(searchId, index);
    const name = useNameFromSearch(searchId, index);
    const [viewing, setViewing] = useState<FaceReviewFace | null>(null);
    /** What is said and not yet saved, by face. */
    const [said, setSaid] = useState<ReadonlyMap<string, Said>>(new Map());
    /** What was saved this visit, by face: "not them" is not on the cards when they are read again. */
    const [saved, setSaved] = useState<ReadonlyMap<string, Said>>(new Map());
    const [named, setNamed] = useState(() => keptNamed(searchId, index));
    /** Said not to be whom the item has the face as. */
    const [notSame, setNotSame] = useState(false);

    if (isPending) {
        return (
            <Group gap="sm" justify="center" p="md">
                <Loader size="sm" />
            </Group>
        );
    }

    if (isError) {
        return (
            <Text size="sm" c="oxblood">
                {error.message}
            </Text>
        );
    }

    /** Who the item has the face as, unless that was said to be a mistake. */
    const knownAs = standing?.state === "known" ? standing.performer : null;
    const offered = offeredNames(
        data.likely,
        data.matches.filter((match) => said.get(match.face.id) === "them")
    ).filter((tag) => !(notSame && tag.tagId === knownAs?.tagId));
    const pending = data.matches.filter((match) => (said.get(match.face.id) ?? "open") !== "open");
    const them = pending.filter((match) => said.get(match.face.id) === "them").length;
    const notThem = pending.length - them;
    const save = (performer: FaceSearchName["performer"]) =>
        name.mutate(
            {
                performer,
                notSame,
                people: pending.map((match) => ({
                    mediaId: match.face.mediaId,
                    faceIds: match.faceIds,
                    shownFaceId: match.face.id,
                    verdict: said.get(match.face.id) === "them" ? "is" : "isNot",
                })),
            },
            {
                onSuccess: (result) => {
                    const fixed = { tagId: result.tagId, name: result.name };

                    setSaved((current) => new Map([...current, ...said]));
                    setSaid(new Map());
                    setNamed(fixed);

                    try {
                        sessionStorage.setItem(namedKey(searchId, index), JSON.stringify(fixed));
                    } catch {
                        // Without it, coming back asks for the name again; nothing else is lost.
                    }

                    onNamed?.(fixed);
                },
            }
        );

    const press = (faceId: string, next: Said) =>
        setSaid((current) => new Map(current).set(faceId, next));

    /** The names a card shows, each saying that is who the face is; none once it has a name. */
    const cardNames = (tags: readonly { tagId: string; name: string }[], refused = false) =>
        !named && tags.length > 0 ? (
            <Group gap={4} my={2}>
                {tags.map((tag) => (
                    <NameButton
                        key={tag.tagId}
                        name={tag.name}
                        // Said not to be them, which that name would refuse it.
                        disabled={refused || name.isPending}
                        onName={() => save({ by: "id", tagId: tag.tagId })}
                    />
                ))}
            </Group>
        ) : undefined;

    return (
        <Stack gap="xs">
            {standing && !named && (
                <Standing
                    standing={standing}
                    noun={sourceNoun(atMs)}
                    notSame={notSame}
                    onNotSame={setNotSame}
                />
            )}
            <Text size="xs" c="dimmed">
                The {data.matches.length} most alike, best first. Press a face that is them; press
                again for not them. Press a name if that is who it is. &ldquo;Look&rdquo; shows
                where it was seen.
            </Text>
            <CardRows>
                <SourceCard crop={sourceCrop} atMs={atMs} />
                {data.matches.map((match) => {
                    const id = match.face.id;
                    const strength = STRENGTH_LABEL[matchStrength(match.score)];
                    const known = match.performers.map((tag) => tag.name).join(", ");
                    const done =
                        saved.get(id) ??
                        (named && match.confirmed?.tagId === named.tagId ? "them" : undefined);

                    if (done && done !== "open") {
                        return (
                            <PersonCardView
                                key={id}
                                face={match.face}
                                others={match.others}
                                size={CARD}
                                mark={done === "them" ? MARKS.them : MARKS.notThem}
                                look={done === "them" ? "chosen" : "faded"}
                                caption={`${done === "them" ? "Tagged" : "Not"} ${named?.name ?? ""}`}
                                label={`${match.title}: saved`}
                                onPlay={setViewing}
                                file={match.file}
                            />
                        );
                    }

                    // Somebody else's already: said elsewhere, and corrected there.
                    if (match.confirmed) {
                        return (
                            <PersonCardView
                                key={id}
                                face={match.face}
                                others={match.others}
                                size={CARD}
                                mark={MARKS.open}
                                look="plain"
                                caption={named ? match.confirmed.name : `${strength} · confirmed`}
                                note={cardNames([match.confirmed])}
                                lit={!named}
                                label={`${match.title}: confirmed as ${match.confirmed.name}`}
                                onPlay={setViewing}
                                file={match.file}
                            />
                        );
                    }

                    const state = said.get(id) ?? "open";

                    return (
                        <PersonCardView
                            key={id}
                            face={match.face}
                            others={match.others}
                            size={CARD}
                            mark={
                                state === "them"
                                    ? MARKS.them
                                    : state === "notThem"
                                      ? MARKS.notThem
                                      : MARKS.open
                            }
                            look={
                                state === "them"
                                    ? "chosen"
                                    : state === "notThem"
                                      ? "faded"
                                      : "plain"
                            }
                            caption={known && named ? `${strength} · ${known}` : strength}
                            note={cardNames(match.performers, state === "notThem")}
                            label={`${match.title}: ${
                                state === "them"
                                    ? "them"
                                    : state === "notThem"
                                      ? "not them"
                                      : "nothing said"
                            }`}
                            onPress={() => press(id, NEXT_SAID[state])}
                            peekState={{
                                state: TICK_OF[state],
                                threeWay: true,
                                onSet: (tick) => press(id, SAID_OF[tick]),
                            }}
                            onPlay={setViewing}
                            file={match.file}
                        />
                    );
                })}
            </CardRows>

            <Stack
                gap={6}
                py="xs"
                style={{
                    position: "sticky",
                    bottom: 0,
                    zIndex: 2,
                    background: "var(--ps-surface)",
                }}
            >
                <Text size="sm">
                    {named && pending.length === 0 ? (
                        <>
                            ✓ Saved. Open <PerformerLink tagId={named.tagId} name={named.name} />
                        </>
                    ) : (
                        `This ${sourceNoun(atMs)}${them > 0 ? ` and ${items(them)} more` : ""}${
                            notThem > 0 ? `; ${notThem} not them` : ""
                        }`
                    )}
                </Text>
                {named ? (
                    <Button
                        color="brass"
                        className={classes.wrapButton}
                        style={{ alignSelf: "flex-start" }}
                        loading={name.isPending}
                        disabled={pending.length === 0}
                        onClick={() => save({ by: "id", tagId: named.tagId })}
                    >
                        Save as {named.name}
                    </Button>
                ) : (
                    <>
                        {/* A guess, so only a few; any other name is pressed on its card. */}
                        {offered.length > 0 && (
                            <Group gap={6} wrap="wrap">
                                <Text size="xs" c="dimmed">
                                    Most likely:
                                </Text>
                                {offered.map((tag) => (
                                    <NameButton
                                        key={tag.tagId}
                                        name={tag.name}
                                        why={
                                            tag.here !== null
                                                ? `in this ${sourceNoun(atMs)}`
                                                : tag.score !== null
                                                  ? STRENGTH_LABEL[
                                                        matchStrength(tag.score)
                                                    ].toLowerCase()
                                                  : undefined
                                        }
                                        disabled={name.isPending}
                                        onName={() => save({ by: "id", tagId: tag.tagId })}
                                    />
                                ))}
                            </Group>
                        )}
                        {/* Somebody already named here is no mystery, unless it is not them. */}
                        {(knownAs === null || notSame) && (
                            <Group gap="xs" wrap="wrap" align="center">
                                <Button
                                    variant="default"
                                    h={44}
                                    loading={
                                        name.isPending && name.variables?.performer.by === "unnamed"
                                    }
                                    disabled={name.isPending}
                                    onClick={() => save({ by: "unnamed" })}
                                    style={{ alignSelf: "flex-start" }}
                                >
                                    {them > 0
                                        ? `Tag ${items(them + 1)} without a name`
                                        : "Tag without a name"}
                                </Button>
                                {them === 0 && (
                                    <Text size="xs" c="dimmed" style={{ flex: "1 1 14rem" }}>
                                        Press another item they are in as well, and the app can
                                        start finding them.
                                    </Text>
                                )}
                            </Group>
                        )}
                        <NameBox
                            busy={name.isPending}
                            disabled={false}
                            action={(typed) => `Tag ${items(them + 1)} as ${typed}`}
                            onName={(typed) => save({ by: "name", name: typed })}
                        />
                    </>
                )}
                {name.isError && (
                    <Text size="xs" c="oxblood">
                        {name.error.message}
                    </Text>
                )}
            </Stack>

            <FaceViewDrawer
                face={viewing}
                onClose={() => setViewing(null)}
                note="The search stays as it is while you look."
            />
        </Stack>
    );
};

/**
 * Where a face in an uploaded picture is seen (§14k "Utilities"): the same matches, best first and
 * each looked at in place, and who it most likely is — read-only, since a picture from outside the
 * library is nobody's item to tag, and the person asking may not be one who names anybody.
 */
const SeenIn: React.FC<{ searchId: string; index: number }> = ({ searchId, index }) => {
    const { data, isPending, isError, error } = useFaceSearchMatches(searchId, index);
    const [viewing, setViewing] = useState<FaceReviewFace | null>(null);

    if (isPending) {
        return (
            <Group gap="sm" justify="center" p="md">
                <Loader size="sm" />
            </Group>
        );
    }

    if (isError) {
        return (
            <Text size="sm" c="oxblood">
                {error.message}
            </Text>
        );
    }

    if (data.matches.length === 0) {
        return (
            <Text size="sm" c="dimmed" ta="center">
                Nobody in this room&rsquo;s libraries has a face to compare with yet.
            </Text>
        );
    }

    return (
        <Stack gap="xs">
            {data.likely.length > 0 && (
                <Group gap={8} wrap="wrap">
                    <Text size="sm" c="dimmed">
                        Most likely:
                    </Text>
                    {data.likely.map((tag) => (
                        <Group key={tag.tagId} gap={4} wrap="nowrap">
                            <PerformerLink tagId={tag.tagId} name={tag.name} />
                            {tag.score !== null && (
                                <Text size="xs" c="dimmed">
                                    {STRENGTH_LABEL[matchStrength(tag.score)].toLowerCase()}
                                </Text>
                            )}
                        </Group>
                    ))}
                </Group>
            )}
            <Text size="xs" c="dimmed">
                The {data.matches.length} most alike, best first. &ldquo;Look&rdquo; shows where
                each was seen.
            </Text>
            <CardRows>
                {data.matches.map((match) => {
                    const strength = STRENGTH_LABEL[matchStrength(match.score)];
                    const who =
                        match.confirmed?.name ?? match.performers.map((tag) => tag.name).join(", ");

                    return (
                        <PersonCardView
                            key={match.face.id}
                            face={match.face}
                            others={match.others}
                            size={CARD}
                            mark={MARKS.open}
                            look="plain"
                            caption={who ? `${strength} · ${who}` : strength}
                            lit
                            label={match.title}
                            onPlay={setViewing}
                            file={match.file}
                        />
                    );
                })}
            </CardRows>

            <FaceViewDrawer
                face={viewing}
                onClose={() => setViewing(null)}
                note="The search stays as it is while you look."
            />
        </Stack>
    );
};

/**
 * Asking about one moment: the frame, its faces, and the matches for the face chosen. Read-only
 * for an uploaded picture, which names nobody.
 */
export const Asked: React.FC<{
    searchId: string | null;
    picture: Picture | null;
    chosen: number | null;
    onChoose: (index: number) => void;
    failedToStart: string | null;
    onRetry: () => void;
    atMs: number | null;
    readOnly?: boolean;
    onNamed?: (performer: { tagId: string; name: string }) => void;
}> = ({
    searchId,
    picture,
    chosen,
    onChoose,
    failedToStart,
    onRetry,
    atMs,
    readOnly = false,
    onNamed,
}) => {
    const { data: search } = useFaceSearch(searchId);
    const what = atMs === null ? "photo" : "frame";

    const done = search?.state === "done";
    const faces = done ? search.faces : [];
    // One face needs no choosing.
    const selected =
        chosen !== null && chosen < faces.length ? chosen : faces.length === 1 ? 0 : null;
    const failure = failedToStart ?? (search?.state === "failed" ? search.error : null);

    return (
        <Stack gap="md" className={classes.breakNames}>
            {picture && (
                <Box ta="center">
                    <FramePicture
                        picture={picture}
                        faces={faces}
                        selected={selected}
                        onSelect={onChoose}
                    />
                </Box>
            )}

            {failure !== null ? (
                <Group gap="sm" justify="center">
                    <Text size="sm" c="oxblood">
                        Could not read the {what}
                        {failure ? `: ${failure}` : ""}
                    </Text>
                    <Button variant="default" onClick={onRetry}>
                        Try again
                    </Button>
                </Group>
            ) : !done ? (
                <Group gap="sm" justify="center">
                    <Loader size="sm" />
                    <Text size="sm" c="dimmed">
                        Reading the {what}… this can take several seconds.
                    </Text>
                </Group>
            ) : faces.length === 0 ? (
                <Text size="sm" c="dimmed" ta="center">
                    {atMs === null
                        ? "No faces found in this photo. A face too small, or turned well away, is not read."
                        : "No faces found on this frame. A face too small, or turned well away, is not read — try a moment where it is larger."}
                </Text>
            ) : (
                <>
                    <Comparing
                        picture={picture}
                        faces={faces}
                        selected={selected}
                        onSelect={onChoose}
                    />
                    {selected !== null && searchId && readOnly && (
                        <SeenIn key={selected} searchId={searchId} index={selected} />
                    )}
                    {selected !== null && searchId && !readOnly && (
                        <Matches
                            // Each face is its own question, with its own name and marks.
                            key={selected}
                            searchId={searchId}
                            index={selected}
                            sourceCrop={
                                picture
                                    ? {
                                          url: picture.url,
                                          rect: faceSquare(
                                              faces[selected]!,
                                              picture.width,
                                              picture.height
                                          ),
                                          frame: faceSquare(
                                              faces[selected]!,
                                              picture.width,
                                              picture.height
                                          ),
                                      }
                                    : null
                            }
                            atMs={atMs}
                            standing={faces[selected]!.standing}
                            onNamed={onNamed}
                        />
                    )}
                </>
            )}
        </Stack>
    );
};

/** What of an item a face is seen at, read from its original. */
const stillUrl = (mediaId: string, atMs: number | null): string =>
    `/api/media/${encodeURIComponent(mediaId)}/still${atMs === null ? "" : `?at=${atMs}`}`;

/** How far the playhead may be from a frame and still be showing it. */
const SAME_FRAME_MS = 20;

/** The viewer's search, open or not: what `useWhoIsThis` holds and `WhoIsThisPanel` draws. */
export interface WhoIsThisSearch {
    opened: boolean;
    /** Ask about a moment of the item on screen; null is a photograph. */
    ask: (atMs: number | null) => void;
    close: () => void;
    searchId: string | null;
    picture: Picture | null;
    atMs: number | null;
    chosen: number | null;
    choose: (index: number) => void;
    failedToStart: string | null;
    retry: () => void;
}

/**
 * The viewer's "Who is this?", a tab of the Find tray (§5e "Find and leap"). For administrators,
 * as every face surface is: on a video, about the frame pinned, with the film stopped; on a
 * photograph, about the whole picture.
 *
 * While it is open the page and the player must not act on keys meant for this view, Delete among
 * them, which is the page's to see to.
 */
export const useWhoIsThis = ({
    mediaId,
    positionRef,
    elementRef,
}: {
    mediaId: string;
    positionRef: { current: number };
    elementRef: { current: HTMLVideoElement | null };
}): WhoIsThisSearch => {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const start = useStartFaceSearch();

    /** Asked, and waiting for the search to exist: the moment and the frame drawn for it. */
    const [starting, setStarting] = useState<{
        atMs: number | null;
        picture: Picture | null;
    } | null>(null);
    /** Whether this page put the search into the history, and so may take it back out by Back. */
    const pushed = useRef(false);
    /** Closed while the search was still on its way into the address: taken out on arriving. */
    const dropping = useRef(false);
    /** Which press is current: an answer, or a picture, for one since closed is dropped. */
    const asking = useRef(0);
    /**
     * The last search and what it was about: going to the matches and back to the same frame
     * finds the search as it was, with the name given and the rest still to tick.
     */
    const last = useRef<{ mediaId: string; atMs: number | null; searchId: string } | null>(null);

    const searchId = searchParams.get("who");
    const chosenParam = Number(searchParams.get("whoFace"));
    const chosen =
        searchParams.has("whoFace") && Number.isInteger(chosenParam) ? chosenParam : null;

    // Waited for until the address has it, or the matches would show for a moment in between.
    useEffect(() => {
        if (searchId === null) return;

        setStarting(null);
        if (dropping.current) {
            dropping.current = false;
            pushed.current = false;
            router.back();
        }
    }, [searchId, router]);

    const atMs = starting ? starting.atMs : parseAtParam(searchParams.get("at"));
    // Read once a search, not every render: it is a few hundred kilobytes of text.
    const kept = useMemo(() => (searchId ? keptPicture(searchId) : null), [searchId]);

    /** This page's address with `change` applied: the search lives in it. */
    const addressWith = (change: Record<string, string | null>): string => {
        const next = new URLSearchParams(searchParams.toString());

        for (const [key, value] of Object.entries(change)) {
            if (value === null) next.delete(key);
            else next.set(key, value);
        }

        const query = next.toString();

        return query ? `${pathname}?${query}` : pathname;
    };

    /** The search into the address, at the moment asked about, so coming back finds both. */
    const show = (id: string, moment: number | null) => {
        router.push(
            addressWith({
                who: id,
                whoFace: null,
                at: moment === null ? null : String(moment),
            }),
            { scroll: false }
        );
        pushed.current = true;
    };

    const send = (moment: number | null, drawn: Promise<Picture | null>, mine: number) =>
        start.mutate(
            // A photograph has no moment; the service reads it whole whatever is sent.
            { mediaId, atMs: moment ?? 0 },
            {
                onSuccess: async (search) => {
                    keepPicture(search.id, await drawn);
                    if (mine !== asking.current) return;

                    last.current = { mediaId, atMs: moment, searchId: search.id };
                    show(search.id, moment);
                },
            }
        );

    const ask = (moment: number | null) => {
        const mine = ++asking.current;

        dropping.current = false;

        const video = elementRef.current;

        // Stopped on the frame being asked about, rather than playing on under the question.
        video?.pause();

        if (last.current?.mediaId === mediaId && last.current.atMs === moment) {
            show(last.current.searchId, moment);

            return;
        }

        // Drawn from the player where it is showing that very frame, which is at once; otherwise
        // read from the original, as the search does.
        const onScreen =
            moment !== null && Math.abs(positionRef.current - moment) <= SAME_FRAME_MS
                ? pictureOfVideo(video)
                : null;
        const drawn = onScreen
            ? Promise.resolve(onScreen)
            : pictureOfPhoto(stillUrl(mediaId, moment));

        setStarting({ atMs: moment, picture: onScreen });
        void drawn.then((picture) => {
            if (mine === asking.current) {
                setStarting((current) => current && { ...current, picture });
            }
        });
        send(moment, drawn, mine);
    };

    const close = () => {
        asking.current += 1;
        setStarting(null);
        start.reset();

        if (searchId === null) {
            dropping.current = pushed.current;

            return;
        }

        if (pushed.current) {
            pushed.current = false;
            router.back();
        } else {
            router.replace(addressWith({ who: null, whoFace: null }), { scroll: false });
        }
    };

    return {
        opened: starting !== null || searchId !== null,
        ask,
        close,
        searchId,
        picture: starting ? starting.picture : kept,
        atMs,
        chosen,
        choose: (index) =>
            router.replace(addressWith({ whoFace: String(index) }), { scroll: false }),
        failedToStart: start.isError ? start.error.message : null,
        retry: () => ask(atMs),
    };
};

/** The search as it is drawn: the frame, its faces, and the matches for the one chosen. */
export const WhoIsThisPanel: React.FC<{
    search: WhoIsThisSearch;
    /** Who the face was named as, once that is saved. */
    onNamed: (performer: { tagId: string; name: string }) => void;
}> = ({ search, onNamed }) => (
    <Asked
        // A new search starts its choosing afresh.
        key={search.searchId ?? "starting"}
        searchId={search.searchId}
        picture={search.picture}
        chosen={search.chosen}
        onChoose={search.choose}
        failedToStart={search.failedToStart}
        onRetry={search.retry}
        atMs={search.atMs}
        onNamed={onNamed}
    />
);

/**
 * Who is this?, asked of a face a review shows (§5f "Who is this?"): the moment that face was seen,
 * asked about without leaving the review — the same search, frame and results as the viewer's, in
 * a dialogue over the list. Kept here rather than in the address: the review's own place is what
 * Back returns to, and closing the dialogue is Back.
 *
 * A hook, not a component, so the dialogue can sit outside whatever asked — a closer look that
 * closes as the dialogue opens would otherwise take the dialogue with it.
 */
export const useWhoIsThisAt = (): {
    ask: (face: FaceReviewFace) => void;
    dialogue: React.ReactNode;
} => {
    const narrow = useMediaQuery("(max-width: 48em)");
    const start = useStartFaceSearch();
    const [asked, setAsked] = useState<{
        face: FaceReviewFace;
        picture: Picture | null;
        searchId: string | null;
    } | null>(null);
    const [chosen, setChosen] = useState<number | null>(null);
    /** Which press is current: an answer to one since closed is dropped. */
    const asking = useRef(0);

    const close = () => {
        asking.current += 1;
        setAsked(null);
        setChosen(null);
        start.reset();
    };

    useCloseOnBack(asked !== null, close);

    const send = (face: FaceReviewFace, mine: number) =>
        start.mutate(
            // A photograph has no moment; the service reads it whole whatever is sent.
            { mediaId: face.mediaId, atMs: Math.round(face.atMs ?? 0) },
            {
                onSuccess: (search) => {
                    if (mine !== asking.current) return;

                    setAsked((current) => current && { ...current, searchId: search.id });
                },
            }
        );

    const ask = (face: FaceReviewFace) => {
        const mine = ++asking.current;

        setChosen(null);
        setAsked({ face, picture: null, searchId: null });
        // The search and the picture shown while it runs go at once: neither waits on the other.
        send(face, mine);
        void pictureOfPhoto(
            stillUrl(face.mediaId, face.kind === "video" ? Math.round(face.atMs ?? 0) : null)
        ).then((picture) => {
            if (mine === asking.current) {
                setAsked((current) => current && { ...current, picture });
            }
        });
    };

    const atMs = asked && asked.face.kind === "video" ? Math.round(asked.face.atMs ?? 0) : null;

    return {
        ask,
        dialogue: (
            <Modal
                opened={asked !== null}
                onClose={close}
                size="80rem"
                fullScreen={narrow}
                title={
                    <Text fw={600}>
                        Who is this?
                        {atMs !== null && (
                            <>
                                {" "}
                                <Text component="span" c="dimmed" fw={400}>
                                    at {formatTimecode(atMs)}
                                </Text>
                            </>
                        )}
                    </Text>
                }
            >
                {asked && (
                    <Asked
                        key={asked.searchId ?? "starting"}
                        searchId={asked.searchId}
                        picture={asked.picture}
                        chosen={chosen}
                        onChoose={setChosen}
                        failedToStart={start.isError ? start.error.message : null}
                        onRetry={() => send(asked.face, asking.current)}
                        atMs={atMs}
                    />
                )}
            </Modal>
        ),
    };
};
