"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
    Alert,
    Button,
    Checkbox,
    Group,
    Loader,
    Modal,
    SegmentedControl,
    Stack,
    Text,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";

import {
    nukeMovable,
    nukeVerdict,
    type NukeItem,
    type NukePreviewResponse,
    type NukeVerdict,
} from "@private-stock/core";

import reviewClasses from "@/components/review/Review.module.scss";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { formatBytes } from "@/lib/dupeTriage";

import { ClearOutProgress } from "./ClearOutProgress";
import classes from "./ClearingOut.module.scss";
import { useClearOutRun } from "./useClearOutRun";

/**
 * Nuke a performer (§10j): a one-time verdict on everything they are alone in.
 *
 * Three columns. **Goes**: their solo items, seen or not. **Stays**: what you rated 3★ or more
 * and your favourites, unless the reach says otherwise, and what you cut clips from.
 * **Shared**: someone else is in it, and it always stays. Clicking a tile moves it between Goes and Stays, for this send
 * only. The button is held down, because a nuke reaches items nobody has seen.
 *
 * Afterwards nothing marks the performer. Their tag, faces and whatever stayed are kept, and they
 * are a performer like any other.
 */

interface NukeDialogProps {
    tagId: string | null;
    onClose: () => void;
}

const HOLD_MS = 1200;

const badge = (item: NukeItem): string | null => {
    if (item.shared) return "+1";
    if (item.favorite) return "♥";
    if (item.hasClip) return "clips";
    if (item.hasKeyword) return "keyword";
    if (item.rating) return `${item.rating}★`;

    return null;
};

const sum = (items: NukeItem[]): number => items.reduce((total, item) => total + item.bytes, 0);

const MiniTile: React.FC<{ item: NukeItem; moved: boolean; onMove: () => void }> = ({
    item,
    moved,
    onMove,
}) => {
    const movable = nukeMovable(item);
    const mark = badge(item);
    const label = `${item.title ?? item.relPath}${
        item.shared
            ? ", someone else is in it"
            : item.alwaysKeep
              ? ", kept: someone else's, or in a playlist"
              : ", click to move"
    }`;

    return (
        <button
            type="button"
            className={classes.miniTile}
            data-moved={moved || undefined}
            disabled={!movable}
            onClick={onMove}
            title={label}
            aria-label={label}
        >
            {item.coverUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.coverUrl} alt="" loading="lazy" />
            )}
            {mark && <span className={classes.corner}>{mark}</span>}
        </button>
    );
};

const Column: React.FC<{
    title: string;
    note: string;
    items: NukeItem[];
    goes?: boolean;
    moved: ReadonlySet<string>;
    onMove: (item: NukeItem) => void;
}> = ({ title, note, items, goes, moved, onMove }) => (
    <section className={classes.column} data-goes={goes || undefined} aria-label={title}>
        <Group justify="space-between" gap="xs" wrap="nowrap">
            <Text fw={600} c={goes ? "oxblood.3" : undefined}>
                {title}
            </Text>
            <Text size="sm" c="dimmed" style={{ fontVariantNumeric: "tabular-nums" }}>
                {items.length.toLocaleString()} · {formatBytes(sum(items))}
            </Text>
        </Group>
        <Text size="xs" c="dimmed">
            {note}
        </Text>
        <div className={classes.mini}>
            {items.map((item) => (
                <MiniTile
                    key={item.id}
                    item={item}
                    moved={moved.has(item.id)}
                    onMove={() => onMove(item)}
                />
            ))}
        </div>
    </section>
);

/**
 * A button that acts only after being held, by pointer or by Enter or Space.
 *
 * The press captures the pointer and the button takes no touch gestures, because a phone
 * otherwise reads a held finger as a long-press: Android fires its context menu at about half a
 * second and cancels the touch, which ended every hold before it filled. Letting go early, or
 * sliding off the button, still calls it off, and a press too short to count says so.
 */
const HoldButton: React.FC<{ label: string; disabled: boolean; onHeld: () => void }> = ({
    label,
    disabled,
    onHeld,
}) => {
    const fill = useRef<HTMLSpanElement>(null);
    const frame = useRef<number | null>(null);
    const [hint, setHint] = useState(false);

    /** Stops the fill; `early` when it was let go before filling, which earns the hint. */
    const cancel = (early = true) => {
        if (frame.current === null) return;
        cancelAnimationFrame(frame.current);
        frame.current = null;
        if (fill.current) fill.current.style.width = "0";
        if (early) setHint(true);
    };

    const begin = () => {
        if (disabled || frame.current !== null) return;

        setHint(false);
        const started = performance.now();
        const step = () => {
            const share = Math.min(1, (performance.now() - started) / HOLD_MS);

            if (fill.current) fill.current.style.width = `${share * 100}%`;

            if (share < 1) {
                frame.current = requestAnimationFrame(step);
            } else {
                frame.current = null;
                if (fill.current) fill.current.style.width = "0";
                onHeld();
            }
        };

        frame.current = requestAnimationFrame(step);
    };

    useEffect(() => () => cancel(false), []);

    return (
        <Stack gap={4} align="flex-end">
            <Button
                color="oxblood"
                className={classes.hold}
                disabled={disabled}
                onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    begin();
                }}
                onPointerMove={(event) => {
                    // Captured, so leaving the button is no longer an event of its own.
                    const box = event.currentTarget.getBoundingClientRect();
                    const outside =
                        event.clientX < box.left ||
                        event.clientX > box.right ||
                        event.clientY < box.top ||
                        event.clientY > box.bottom;

                    if (outside) cancel();
                }}
                onPointerUp={() => cancel()}
                onPointerCancel={() => cancel()}
                onContextMenu={(event) => event.preventDefault()}
                onKeyDown={(event) => {
                    if ((event.key === "Enter" || event.key === " ") && !event.repeat) {
                        event.preventDefault();
                        begin();
                    }
                }}
                onKeyUp={(event) => {
                    if (event.key === "Enter" || event.key === " ") cancel();
                }}
                // A click alone does nothing: the hold is the confirmation.
                onClick={(event) => event.preventDefault()}
            >
                <span ref={fill} className={classes.holdFill} />
                {label}
            </Button>
            {hint && (
                <Text size="xs" c="dimmed" role="status">
                    Keep holding until the bar fills.
                </Text>
            )}
        </Stack>
    );
};

export const NukeDialog: React.FC<NukeDialogProps> = ({ tagId, onClose }) => {
    const phone = useMediaQuery("(max-width: 48em)");
    const run = useClearOutRun();
    const [everythingSolo, setEverythingSolo] = useState(false);
    const [favouritesToo, setFavouritesToo] = useState(false);
    const [toGoes, setToGoes] = useState<ReadonlySet<string>>(new Set());
    const [toStays, setToStays] = useState<ReadonlySet<string>>(new Set());

    // Both reaches are off, and nothing is moved, each time the dialog opens (§10j): set back
    // on the way out, so the next opening starts there whichever performer it is.
    const close = () => {
        setEverythingSolo(false);
        setFavouritesToo(false);
        setToGoes(new Set());
        setToStays(new Set());
        onClose();
    };

    const { data, isLoading, error } = useQuery({
        queryKey: queryKeys.media.nukePreview(tagId ?? ""),
        queryFn: () => api<NukePreviewResponse>(`/api/clear-out/performers/${tagId}`),
        enabled: tagId !== null,
    });

    const reach = { everythingSolo, favouritesToo: everythingSolo && favouritesToo };
    const moves = { toGoes, toStays };

    const columns = useMemo(() => {
        const sorted: Record<NukeVerdict, NukeItem[]> = { goes: [], stays: [], shared: [] };

        for (const item of data?.items ?? []) {
            sorted[nukeVerdict(item, reach, moves)].push(item);
        }

        return sorted;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data, everythingSolo, favouritesToo, toGoes, toStays]);

    const move = (item: NukeItem) => {
        const now = nukeVerdict(item, reach, moves);
        const goes = new Set(toGoes);
        const stays = new Set(toStays);

        goes.delete(item.id);
        stays.delete(item.id);
        (now === "goes" ? stays : goes).add(item.id);
        setToGoes(goes);
        setToStays(stays);
    };

    const moved = useMemo(() => new Set([...toGoes, ...toStays]), [toGoes, toStays]);
    const unseen = columns.goes.filter((item) => !item.seen).length;
    const name = data?.tag.name ?? "this performer";

    const send = () =>
        void run.start({
            kind: "performer",
            tagId: tagId!,
            reach,
            moveToGoes: [...toGoes],
            moveToStays: [...toStays],
        });

    const sending = run.state.phase !== "idle";

    return (
        <>
            <Modal
                opened={tagId !== null && !sending}
                onClose={close}
                size="80rem"
                fullScreen={phone}
                title={`Nuke ${name}?`}
                className={reviewClasses.breakNames}
            >
                {isLoading && <Loader />}
                {error && (
                    <Alert color="oxblood" variant="light">
                        Their items could not be read.
                    </Alert>
                )}
                {data && (
                    <Stack gap="md">
                        <Text size="sm" c="dimmed">
                            A one-time clear-out. Afterwards {name} is a performer like any other:
                            their tag, faces and whatever stays are kept.
                        </Text>

                        <Group gap="md" align="center">
                            <SegmentedControl
                                value={everythingSolo ? "all" : "default"}
                                onChange={(value) => setEverythingSolo(value === "all")}
                                data={[
                                    { value: "default", label: "Keep 3★+ and favourites" },
                                    { value: "all", label: "Everything solo" },
                                ]}
                            />
                            {everythingSolo && (
                                <Checkbox
                                    className={reviewClasses.tick}
                                    label="Favourites too"
                                    checked={favouritesToo}
                                    onChange={(event) =>
                                        setFavouritesToo(event.currentTarget.checked)
                                    }
                                    color="oxblood"
                                />
                            )}
                        </Group>

                        <div className={classes.columns}>
                            <Column
                                title="Goes"
                                goes
                                note={
                                    everythingSolo
                                        ? "Their solo items at any rating, unless kept below"
                                        : "Their solo items: unrated, or rated 2★ or less"
                                }
                                items={columns.goes}
                                moved={moved}
                                onMove={move}
                            />
                            <Column
                                title="Stays"
                                note={
                                    everythingSolo
                                        ? favouritesToo
                                            ? "Clips, keywords, playlists, or someone else keeps"
                                            : "Favourites, clips, keywords, playlists, or someone else keeps"
                                        : "Rated 3★+, favourites, clips, keywords, playlists, or someone else keeps"
                                }
                                items={columns.stays}
                                moved={moved}
                                onMove={move}
                            />
                            <Column
                                title="Shared · stays"
                                note="Someone else is in it"
                                items={columns.shared}
                                moved={moved}
                                onMove={move}
                            />
                        </div>

                        <Text size="xs" c="dimmed">
                            Click a tile to move it between Goes and Stays. ★ your rating, ♥
                            favourite, +1 someone else is in it.
                        </Text>

                        {unseen > 0 && (
                            <Text size="sm" c="oak.3">
                                {unseen.toLocaleString()} of these you have never seen. That is what
                                a nuke is for.
                            </Text>
                        )}

                        <Group justify="flex-end">
                            <Button variant="subtle" onClick={close}>
                                Cancel
                            </Button>
                            <HoldButton
                                label={`Hold to nuke · ${columns.goes.length.toLocaleString()} items`}
                                disabled={columns.goes.length === 0}
                                onHeld={send}
                            />
                        </Group>
                    </Stack>
                )}
            </Modal>

            <ClearOutProgress
                state={run.state}
                retentionDays={data?.retentionDays ?? 7}
                onStop={run.stop}
                onClose={() => {
                    run.reset();
                    close();
                }}
            />
        </>
    );
};
