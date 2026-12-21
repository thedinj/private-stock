"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    Alert,
    Anchor,
    Button,
    Checkbox,
    Combobox,
    Group,
    Modal,
    Select,
    Stack,
    Text,
    TextInput,
    useCombobox,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";

import {
    clearOutFilterOf,
    ratingTier,
    type ClearOutPileItem,
    type ClearOutPileResponse,
    type ClearOutPileSort,
    type ClearOutSwitches,
} from "@private-stock/core";

import { LoadFailed } from "@/components/LoadFailed";
import { PageLoader } from "@/components/shell/PageLoader";
import { PagePlate } from "@/components/shell/PagePlate";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { TAG_SEARCH_DEBOUNCE_MS, useTagSearch } from "@/lib/api/tags";
import { formatBytes } from "@/lib/dupeTriage";
import { openFullScreenMode } from "@/lib/fullScreenEntry";
import { DEFAULT_VIEW, NO_MEASURES, viewToParams } from "@/lib/libraryQuery";
import { TASTING_PATH } from "@/lib/showcase/set";
import { defineView, enumField, flagField, useUrlView } from "@/lib/urlView";

import { ClearOutProgress } from "./ClearOutProgress";
import classes from "./ClearingOut.module.scss";
import { NukeDialog } from "./NukeDialog";
import { useClearOutRun } from "./useClearOutRun";

/**
 * Clearing out (§10j): a ladder of piles, and the open pile beside it.
 *
 * The only pile that sends anything is your own verdict, **Thin or worse**: what you rated 2★ or
 * lower. Nothing unseen or unrated is ever in it. The unrated low-resolution videos are a pile for
 * the tasting, and a performer's nuke has its own dialog. A tile clicked is spared: it stays in
 * its place, dimmed, and the spare lasts.
 */

const PAGE = 60;

const SORTS = ["size", "performer", "resolution"] as const satisfies readonly ClearOutPileSort[];

/** The pile's address. The switches are on unless the address turns them off. */
const pileView = defineView("/review/clearing-out", {
    sort: enumField("sort", SORTS, "size"),
    spared: flagField("spared"),
    favOff: flagField("favOff"),
    clipsOff: flagField("clipsOff"),
});

/**
 * The low-resolution pile's address: unrated videos under 480. As the Library's grid, because a
 * bare `/` is the room (the home page) whatever filters ride on it.
 */
const lowResParams = (): URLSearchParams =>
    viewToParams({
        ...DEFAULT_VIEW,
        mode: "grid",
        unrated: "yes",
        measures: { ...NO_MEASURES, resolution: { min: null, max: 480 } },
    });

/**
 * The Library's address for what the send would take now (§10j): the grid and the viewer walk
 * exactly the pile, switches and spares included, for a quick pass before it goes.
 *
 * The Videos tab, in the pile's own order, when the pile is all videos, as it usually is. A
 * photo you rated Thin is in the pile too, and only the All tab shows both; it cannot order by
 * size (`LIBRARY_SORTS`), so then the pass is by date added.
 */
const pileLibraryHref = (
    switches: ClearOutSwitches,
    sort: ClearOutPileSort,
    withPhotos: boolean
): string =>
    `/?${viewToParams({
        ...DEFAULT_VIEW,
        mode: "grid",
        kind: withPhotos ? "all" : "video",
        clearOut: clearOutFilterOf(switches),
        ...(withPhotos
            ? {}
            : sort === "resolution"
              ? { sort: "resolution", direction: "asc" }
              : { sort: "size", direction: "desc" }),
    }).toString()}`;

const minutes = (ms: number | null): string =>
    ms ? `${Math.max(1, Math.round(ms / 60_000))} min` : "";

const Tile: React.FC<{ item: ClearOutPileItem; onToggle: () => void }> = ({ item, onToggle }) => {
    const name = item.title ?? item.relPath;
    const facts = [
        item.performer,
        item.shortSide ? `${item.shortSide}p` : null,
        minutes(item.durationMs),
    ]
        .filter(Boolean)
        .join(" · ");

    return (
        <button
            type="button"
            className={classes.tile}
            data-spared={item.spared || undefined}
            onClick={onToggle}
            aria-pressed={item.spared}
            aria-label={`${name}, ${item.spared ? "spared; click to take the spare back" : "click to spare"}`}
        >
            <div className={classes.picture}>
                {item.coverUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.coverUrl} alt="" loading="lazy" />
                )}
                <span className={`${classes.corner} ${classes.tier}`}>
                    {ratingTier(item.rating)?.title ?? `${item.rating}★`}
                </span>
                <span className={`${classes.corner} ${classes.size}`}>
                    {formatBytes(item.bytes)}
                </span>
                {item.spared && (
                    <span className={`${classes.corner} ${classes.sparedMark}`}>Spared</span>
                )}
            </div>
            <div className={classes.caption}>
                <div>{name}</div>
                <div style={{ color: "var(--mantine-color-dimmed)" }}>{facts || " "}</div>
            </div>
        </button>
    );
};

/** Picks a performer to nuke, by typing their name. */
const PerformerPicker: React.FC<{ onPick: (tagId: string) => void }> = ({ onPick }) => {
    const combobox = useCombobox();
    const [typed, setTyped] = useState("");
    const [debounced] = useDebouncedValue(typed.trim(), TAG_SEARCH_DEBOUNCE_MS);
    const { data } = useTagSearch("performer", "public", debounced, true);
    const tags = debounced ? (data?.tags ?? []) : [];

    return (
        <Combobox
            store={combobox}
            onOptionSubmit={(tagId) => {
                setTyped("");
                combobox.closeDropdown();
                onPick(tagId);
            }}
        >
            <Combobox.Target>
                <TextInput
                    placeholder="Performer’s name"
                    aria-label="Performer to nuke"
                    value={typed}
                    onChange={(event) => {
                        setTyped(event.currentTarget.value);
                        combobox.openDropdown();
                    }}
                    onFocus={() => combobox.openDropdown()}
                    onBlur={() => combobox.closeDropdown()}
                />
            </Combobox.Target>
            <Combobox.Dropdown hidden={tags.length === 0}>
                <Combobox.Options>
                    {tags.slice(0, 12).map((tag) => (
                        <Combobox.Option key={tag.id} value={tag.id}>
                            {tag.name}
                        </Combobox.Option>
                    ))}
                </Combobox.Options>
            </Combobox.Dropdown>
        </Combobox>
    );
};

export const ClearingOutPage: React.FC = () => {
    const router = useRouter();
    const queryClient = useQueryClient();
    const [view, apply] = useUrlView(pileView);
    const [confirming, setConfirming] = useState(false);
    const [nuking, setNuking] = useState<string | null>(null);
    const run = useClearOutRun();

    const switches = { favPerformer: !view.favOff, clips: !view.clipsOff };
    const params = new URLSearchParams({
        sort: view.sort,
        spared: view.spared ? "1" : "0",
        favPerformer: switches.favPerformer ? "1" : "0",
        clips: switches.clips ? "1" : "0",
    }).toString();

    const pile = useInfiniteQuery({
        queryKey: queryKeys.media.clearOutPile(params),
        queryFn: ({ pageParam }) =>
            api<ClearOutPileResponse>(
                `/api/clear-out/pile?${params}&limit=${PAGE}&offset=${pageParam}`
            ),
        initialPageParam: 0,
        getNextPageParam: (last, pages) => (last.hasMore ? pages.length * PAGE : undefined),
    });

    const spare = useMutation({
        mutationFn: (item: ClearOutPileItem) =>
            api("/api/clear-out/spares", {
                method: "PUT",
                body: JSON.stringify({ mediaId: item.id, spared: !item.spared }),
            }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.media.clearOut() }),
    });

    const first = pile.data?.pages[0];
    const items = useMemo(() => pile.data?.pages.flatMap((page) => page.items) ?? [], [pile.data]);
    const summary = first?.summary;
    const retention = first?.retentionDays ?? 7;

    const plate = (
        <PagePlate
            eyebrow="Your verdicts, ready to go"
            title="Clearing out"
            lede="Only what you have rated goes. Nothing unseen, nothing unrated."
        />
    );

    if (pile.isLoading) {
        return (
            <Stack gap="md">
                {plate}
                <PageLoader />
            </Stack>
        );
    }

    if (pile.error || !first || !summary) {
        return (
            <Stack gap="md">
                {plate}
                <LoadFailed
                    error={pile.error}
                    what="the pile"
                    onRetry={() => void pile.refetch()}
                />
            </Stack>
        );
    }

    const lowRes = first.lowRes;

    return (
        <Stack gap="md">
            {plate}

            <div className={classes.ladder}>
                <Stack gap="sm" component="nav" aria-label="Piles">
                    <div className={classes.pile} data-selected>
                        <div className={classes.rule}>Your verdict</div>
                        <Group justify="space-between" wrap="nowrap" gap="xs">
                            <Text fw={600}>Thin or worse</Text>
                            <span className={classes.weight}>{formatBytes(summary.goesBytes)}</span>
                        </Group>
                        <Text size="xs" c="dimmed">
                            {summary.goes.toLocaleString()} items you rated 2★ or 1★.
                        </Text>
                    </div>

                    <div className={classes.pile}>
                        <div className={classes.rule}>Needs a look first</div>
                        <Group justify="space-between" wrap="nowrap" gap="xs">
                            <Text fw={600}>Unrated, under 480</Text>
                            <span
                                className={classes.weight}
                                style={{ color: "var(--mantine-color-verdigris-4)" }}
                            >
                                {formatBytes(lowRes.bytes)}
                            </span>
                        </Group>
                        <Text size="xs" c="dimmed">
                            {lowRes.count.toLocaleString()} videos you have never rated. Never
                            cleared unseen: rate them, and Thin sends them to the pile above.
                        </Text>
                        {lowRes.count > 0 && (
                            <Group gap="xs" mt="xs">
                                <Button
                                    size="compact-sm"
                                    variant="light"
                                    color="verdigris"
                                    onClick={() =>
                                        openFullScreenMode(TASTING_PATH, lowResParams(), (href) =>
                                            router.push(href)
                                        )
                                    }
                                >
                                    Taste them
                                </Button>
                                <Anchor
                                    size="sm"
                                    component={Link}
                                    href={`/?${lowResParams().toString()}`}
                                >
                                    In the library
                                </Anchor>
                            </Group>
                        )}
                    </div>

                    <div className={classes.pile}>
                        <div className={classes.rule}>One performer</div>
                        <Text fw={600}>Nuke a performer…</Text>
                        <Text size="xs" c="dimmed" mb="xs">
                            Everything they are alone in, seen or not, except what you rated 3★+.
                        </Text>
                        <PerformerPicker onPick={setNuking} />
                    </div>
                </Stack>

                <Stack gap="md">
                    <div className={classes.pile}>
                        <div className={classes.figures}>
                            <div>
                                <div className={classes.figure}>
                                    {formatBytes(summary.goesBytes)}
                                </div>
                                <Text size="xs" c="dimmed">
                                    to free
                                </Text>
                            </div>
                            <div>
                                <div className={classes.figure}>
                                    {summary.goes.toLocaleString()}
                                </div>
                                <Text size="xs" c="dimmed">
                                    items go
                                </Text>
                            </div>
                            <Button
                                variant={view.spared ? "light" : "subtle"}
                                color={view.spared ? "verdigris" : "gray"}
                                onClick={() => apply({ spared: !view.spared })}
                                aria-pressed={view.spared}
                            >
                                {summary.spared.toLocaleString()} spared by you ·{" "}
                                {view.spared ? "show all" : "show only these"}
                            </Button>
                        </div>

                        <Group gap="lg" mt="md">
                            <Checkbox
                                checked={switches.favPerformer}
                                onChange={(event) =>
                                    apply({ favOff: !event.currentTarget.checked })
                                }
                                label={`A favourite performer is in it · ${switches.favPerformer ? "keeps" : "would keep"} ${summary.keptFavPerformer.toLocaleString()}`}
                            />
                            <Checkbox
                                checked={switches.clips}
                                onChange={(event) =>
                                    apply({ clipsOff: !event.currentTarget.checked })
                                }
                                label={`It has clips · ${switches.clips ? "keeps" : "would keep"} ${summary.keptClips.toLocaleString()}`}
                            />
                        </Group>
                        {summary.keptOthers > 0 && (
                            <Text size="xs" c="dimmed" mt="xs">
                                {summary.keptOthers.toLocaleString()} more stay because someone else
                                rated them 3★+ or favourited them.
                            </Text>
                        )}
                    </div>

                    <Group justify="space-between" gap="sm">
                        {summary.goes > 0 && (
                            <Button
                                component={Link}
                                href={pileLibraryHref(switches, view.sort, summary.goesPhotos > 0)}
                                variant="light"
                            >
                                Look them over in the library
                            </Button>
                        )}
                        <Text size="sm" c="dimmed">
                            Click a tile to spare it. It stays where it is, dimmed, and is never
                            sent.
                        </Text>
                        <Select
                            aria-label="Order"
                            value={view.sort}
                            onChange={(value) =>
                                value && apply({ sort: value as ClearOutPileSort })
                            }
                            data={[
                                { value: "size", label: "Biggest first" },
                                { value: "performer", label: "By performer" },
                                { value: "resolution", label: "Lowest resolution" },
                            ]}
                            allowDeselect={false}
                            w={190}
                        />
                    </Group>

                    {items.length === 0 ? (
                        <Alert color="gray" variant="light">
                            {view.spared
                                ? "You have spared nothing."
                                : "Nothing here: every Thin item is kept or spared."}
                        </Alert>
                    ) : (
                        <div className={classes.grid}>
                            {items.map((item) => (
                                <Tile
                                    key={item.id}
                                    item={item}
                                    onToggle={() => spare.mutate(item)}
                                />
                            ))}
                        </div>
                    )}

                    {pile.hasNextPage && (
                        <Button
                            variant="default"
                            mx="auto"
                            loading={pile.isFetchingNextPage}
                            onClick={() => void pile.fetchNextPage()}
                        >
                            Show {PAGE} more
                        </Button>
                    )}
                </Stack>
            </div>

            <div className={classes.sendBar}>
                <Group justify="space-between" gap="md">
                    <div>
                        <Text fw={600} style={{ fontVariantNumeric: "tabular-nums" }}>
                            {summary.goes.toLocaleString()} items · {formatBytes(summary.goesBytes)}
                        </Text>
                        <Text size="xs" c="dimmed">
                            Thin or worse, as one clear-out, restorable whole for {retention} days.
                        </Text>
                    </div>
                    <Button
                        color="oxblood"
                        disabled={summary.goes === 0}
                        onClick={() => setConfirming(true)}
                    >
                        Send {summary.goes.toLocaleString()} to the bin…
                    </Button>
                </Group>
            </div>

            <Modal
                opened={confirming}
                onClose={() => setConfirming(false)}
                title="Send to the bin?"
                centered
            >
                <Stack gap="sm">
                    <Text>
                        {summary.goes.toLocaleString()} items you rated Thin or worse ·{" "}
                        {formatBytes(summary.goesBytes)} back when the bin is purged.
                    </Text>
                    <Text size="sm" c="dimmed">
                        Recorded as one clear-out. The bin can restore it whole, or item by item,
                        for {retention} days. Their tags, ratings and faces go with them at the
                        purge.
                    </Text>
                    <Group justify="flex-end">
                        <Button variant="subtle" onClick={() => setConfirming(false)}>
                            Cancel
                        </Button>
                        <Button
                            color="oxblood"
                            onClick={() => {
                                setConfirming(false);
                                void run.start({ kind: "pile", switches });
                            }}
                        >
                            Send {summary.goes.toLocaleString()} to the bin
                        </Button>
                    </Group>
                </Stack>
            </Modal>

            <ClearOutProgress
                state={run.state}
                retentionDays={retention}
                onStop={run.stop}
                onClose={run.reset}
            />

            <NukeDialog tagId={nuking} onClose={() => setNuking(null)} />
        </Stack>
    );
};
