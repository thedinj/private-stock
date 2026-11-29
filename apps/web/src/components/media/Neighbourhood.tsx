"use client";

import { useState } from "react";
import { Drawer, Group, Loader, Modal, SegmentedControl, Stack, Text } from "@mantine/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import {
    neighbourhoodModeSchema,
    type MediaKind,
    type Neighbourhood as NeighbourhoodData,
    type NeighbourhoodMode,
    type NeighbourNode,
    type NeighbourReason,
} from "@private-stock/core";

import { ApiError, api } from "@/lib/api/client";
import { BACKGROUND } from "@/lib/api/background";
import { queryKeys } from "@/lib/api/queryKeys";
import { facetLabel } from "@/lib/facetLabels";

import classes from "./Neighbourhood.module.scss";

/**
 * The neighbourhood (§5e "The jump and the neighbourhood"): the moment on screen in the middle,
 * its nearest on the first ring, each one's own nearest fanned behind it. Distance from the
 * middle is how alike.
 *
 * Touching a neighbour puts it in the middle, which is the walk; touching the middle watches it.
 * The centres passed through run along the top, so the walk can be retraced. A layer over the
 * paused player on a desktop, a sheet from below on a phone.
 */

export interface NeighbourhoodCentre {
    id: string;
    atMs: number | null;
    picture: string | null;
}

interface Props {
    opened: boolean;
    /** Where it opens: the item and the moment on screen when it was asked for. */
    start: NeighbourhoodCentre;
    kind: MediaKind;
    narrow: boolean;
    onClose: () => void;
    /** Watch this one: the item on screen at another moment, or another item. */
    onWatch: (node: { id: string; atMs: number | null }) => void;
}

const RING_RADIUS = 31;
const CHILD_RADIUS = 45;
/** How far apart, in radians, a node's children fan behind it. */
const CHILD_SPREAD = 0.24;

const picture = (node: NeighbourNode): string | null => node.thumbUrl ?? node.coverUrl;

const reasonLabel = (reason: NeighbourReason): string => {
    switch (reason) {
        case "look":
            return "Looks alike";
        case "keyword":
            return facetLabel("tag");
        case "performer":
            return facetLabel("performer");
        case "source":
            return facetLabel("source");
    }
};

const at = (angle: number, radius: number) => ({
    left: `${50 + Math.cos(angle) * radius}%`,
    top: `${50 + Math.sin(angle) * radius}%`,
});

const Pips: React.FC<{ rating: number | null }> = ({ rating }) =>
    rating === null ? null : (
        <span className={classes.pips} aria-label={`Rated ${rating} of 5`}>
            {[1, 2, 3, 4, 5].map((n) => (
                <span key={n} className={`${classes.pip} ${n <= rating ? classes.pipOn : ""}`} />
            ))}
        </span>
    );

const Thumb: React.FC<{ node: NeighbourNode }> = ({ node }) => {
    const src = picture(node);

    return src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a sprite tile, already sized
        <img className={classes.picture} src={src} alt="" loading="lazy" />
    ) : (
        <span className={classes.picture} />
    );
};

const Rings: React.FC<{
    data: NeighbourhoodData;
    onCentre: (node: NeighbourNode) => void;
    onWatch: (node: NeighbourNode) => void;
}> = ({ data, onCentre, onWatch }) => {
    const count = data.ring.length;
    const angleOf = (i: number) => (i / Math.max(count, 1)) * Math.PI * 2 - Math.PI / 2;

    return (
        <div className={classes.field}>
            <svg className={classes.lines} viewBox="0 0 100 100" aria-hidden>
                {data.ring.map((node, i) => {
                    const a = angleOf(i);
                    const x = 50 + Math.cos(a) * RING_RADIUS;
                    const y = 50 + Math.sin(a) * RING_RADIUS;

                    return (
                        <g key={node.id}>
                            <line x1={50} y1={50} x2={x} y2={y} />
                            {node.children.map((child, k) => {
                                const b = a + (k - (node.children.length - 1) / 2) * CHILD_SPREAD;

                                return (
                                    <line
                                        key={child.id}
                                        x1={x}
                                        y1={y}
                                        x2={50 + Math.cos(b) * CHILD_RADIUS}
                                        y2={50 + Math.sin(b) * CHILD_RADIUS}
                                    />
                                );
                            })}
                        </g>
                    );
                })}
            </svg>

            {data.ring.flatMap((node, i) => {
                const a = angleOf(i);

                return node.children.map((child, k) => (
                    <button
                        key={`${node.id}-${child.id}`}
                        type="button"
                        className={`${classes.node} ${classes.second}`}
                        style={at(
                            a + (k - (node.children.length - 1) / 2) * CHILD_SPREAD,
                            CHILD_RADIUS
                        )}
                        onClick={() => onCentre(child)}
                        title={`${child.title} — put in the middle`}
                        aria-label={`Put ${child.title} in the middle`}
                    >
                        <Thumb node={child} />
                    </button>
                ));
            })}

            {data.ring.map((node, i) => (
                <button
                    key={node.id}
                    type="button"
                    className={`${classes.node} ${classes.first}`}
                    style={at(angleOf(i), RING_RADIUS)}
                    onClick={() => onCentre(node)}
                    title={`${node.title} — put in the middle`}
                    aria-label={`Put ${node.title} in the middle`}
                >
                    <Thumb node={node} />
                    <Pips rating={node.rating} />
                    {node.reasons[0] && (
                        <span className={classes.reason}>{reasonLabel(node.reasons[0])}</span>
                    )}
                </button>
            ))}

            <button
                type="button"
                className={`${classes.node} ${classes.centre}`}
                style={{ left: "50%", top: "50%" }}
                onClick={() => onWatch(data.centre)}
                title={`Watch ${data.centre.title} from here`}
                aria-label={`Watch ${data.centre.title} from here`}
            >
                <Thumb node={data.centre} />
                <Pips rating={data.centre.rating} />
                <span className={classes.watch}>Watch from here</span>
            </button>
        </div>
    );
};

export const Neighbourhood: React.FC<Props> = ({
    opened,
    start,
    kind,
    narrow,
    onClose,
    onWatch,
}) => {
    const [trail, setTrail] = useState<NeighbourhoodCentre[]>([start]);
    const [mode, setMode] = useState<NeighbourhoodMode>("all");
    const [startedFrom, setStartedFrom] = useState(start);

    // A fresh opening starts from the moment it was opened at, not from where the last walk ended.
    if (startedFrom !== start) {
        setStartedFrom(start);
        setTrail([start]);
        setMode("all");
    }

    const centre = trail[trail.length - 1];
    const query = useQuery({
        queryKey: queryKeys.media.neighbourhood(centre.id, centre.atMs, mode),
        queryFn: () => {
            const params = new URLSearchParams({ mode });

            if (centre.atMs !== null) params.set("at", String(centre.atMs));

            return api<NeighbourhoodData>(
                `/api/media/${centre.id}/neighbourhood?${params.toString()}`
            );
        },
        enabled: opened,
        placeholderData: keepPreviousData,
        staleTime: 5 * 60_000,
        meta: BACKGROUND,
    });
    const data = query.data;
    const recentre = (node: NeighbourNode) =>
        setTrail((current) => [
            ...current,
            { id: node.id, atMs: kind === "video" ? node.atMs : null, picture: picture(node) },
        ]);

    const body = (
        <Stack gap="sm">
            <SegmentedControl
                value={mode}
                onChange={(value) => setMode(neighbourhoodModeSchema.parse(value))}
                fullWidth={narrow}
                data={[
                    { value: "all", label: "All" },
                    { value: "look", label: "Look" },
                    {
                        value: "tags",
                        label: "Tags",
                        disabled: data !== undefined && !data.centreHasTags,
                    },
                    {
                        value: "performer",
                        label: facetLabel("performer"),
                        disabled: data !== undefined && !data.centreHasPerformer,
                    },
                ]}
            />
            {data && !data.centreHasPerformer && (
                <Text size="xs" c="dimmed">
                    No {facetLabel("performer").toLowerCase()} tagged on the one in the middle.
                </Text>
            )}

            {trail.length > 1 && (
                <div className={classes.trail} aria-label="Where this walk has been">
                    {trail.slice(0, -1).map((step, i) => (
                        <button
                            key={`${step.id}-${i}`}
                            type="button"
                            className={classes.crumb}
                            onClick={() => setTrail((current) => current.slice(0, i + 1))}
                            aria-label={`Back to step ${i + 1}`}
                            title={`Back to step ${i + 1}`}
                        >
                            {step.picture && (
                                // eslint-disable-next-line @next/next/no-img-element -- a sprite tile
                                <img src={step.picture} alt="" />
                            )}
                        </button>
                    ))}
                </div>
            )}

            <div style={{ position: "relative" }}>
                {data ? (
                    <Rings data={data} onCentre={recentre} onWatch={onWatch} />
                ) : (
                    <div className={classes.field} />
                )}
                {(query.isFetching || query.isError || (data && data.ring.length === 0)) && (
                    <div className={classes.status}>
                        {query.isError ? (
                            <Text size="sm" ta="center" maw={320}>
                                {query.error instanceof ApiError
                                    ? query.error.displayMessage
                                    : "The neighbourhood didn't load. Try again."}
                            </Text>
                        ) : query.isFetching ? (
                            <Loader size="sm" color="brass" />
                        ) : (
                            <Text size="sm" c="dimmed">
                                Nothing nearby in this mode.
                            </Text>
                        )}
                    </div>
                )}
            </div>
        </Stack>
    );

    return narrow ? (
        <Drawer
            opened={opened}
            onClose={onClose}
            position="bottom"
            size="85%"
            title="Neighbourhood"
            padding="sm"
        >
            {body}
        </Drawer>
    ) : (
        <Modal opened={opened} onClose={onClose} title="Neighbourhood" size="auto" centered>
            <Group justify="center" miw="min(80vw, 760px)">
                {body}
            </Group>
        </Modal>
    );
};
