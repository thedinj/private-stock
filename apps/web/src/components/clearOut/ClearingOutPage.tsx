"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    Button,
    Checkbox,
    Combobox,
    Group,
    Modal,
    Stack,
    Text,
    TextInput,
    useCombobox,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";

import {
    clearOutFilterOf,
    type ClearOutPileResponse,
    type ClearOutSwitches,
} from "@private-stock/core";

import { LoadFailed } from "@/components/LoadFailed";
import reviewClasses from "@/components/review/Review.module.scss";
import { PageLoader } from "@/components/shell/PageLoader";
import { PagePlate } from "@/components/shell/PagePlate";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { TAG_SEARCH_DEBOUNCE_MS, useTagSearch } from "@/lib/api/tags";
import { formatBytes } from "@/lib/dupeTriage";
import { openFullScreenMode } from "@/lib/fullScreenEntry";
import { DEFAULT_VIEW, NO_MEASURES, viewToParams, type LibraryView } from "@/lib/libraryQuery";
import { TASTING_PATH } from "@/lib/showcase/set";
import { defineView, flagField, useUrlView } from "@/lib/urlView";

import { ClearOutProgress } from "./ClearOutProgress";
import classes from "./ClearingOut.module.scss";
import { NukeDialog } from "./NukeDialog";
import { useClearOutRun } from "./useClearOutRun";

/**
 * Clearing out (§10j): three piles, each a card with its own actions.
 *
 * The only pile that sends anything is your own verdict, **Thin or worse**: what you rated 2★ or
 * lower. Nothing unseen or unrated is ever in it. The unrated low-resolution videos are a pile for
 * the tasting, and a performer's nuke has its own dialog. Either pile is looked over in the
 * Library, where rating an item 3★ or favouriting it is what keeps it.
 */

/** The page's address: the keeps are on unless it turns them off. */
const pileView = defineView("/review/clearing-out", {
    favOff: flagField("favOff"),
    clipsOff: flagField("clipsOff"),
    keywordsOff: flagField("keywordsOff"),
});

/** A pile as a Library grid. A bare `/` is the room (the home page) whatever rides on it. */
const libraryHref = (view: Partial<LibraryView>): string =>
    `/?${viewToParams({ ...DEFAULT_VIEW, mode: "grid", ...view }).toString()}`;

/**
 * What the send would take now, switches included, biggest first (§10j). The All tab, because a
 * photo you rated Thin is in the pile too; the grid and the viewer walk exactly the pile.
 */
const thinView = (switches: ClearOutSwitches): Partial<LibraryView> => ({
    kind: "all",
    clearOut: clearOutFilterOf(switches),
    sort: "size",
    direction: "desc",
});

/** Unrated videos under 480 on the short side. */
const lowResView: Partial<LibraryView> = {
    unrated: "yes",
    measures: { ...NO_MEASURES, resolution: { min: null, max: 480 } },
};

/** The one way into the Library from either pile, so the two read and behave alike. */
const LookThemOver: React.FC<{ view: Partial<LibraryView> }> = ({ view }) => (
    <Button component={Link} href={libraryHref(view)} variant="light">
        Look them over in the library
    </Button>
);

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
    const [view, apply] = useUrlView(pileView);
    const [confirming, setConfirming] = useState(false);
    const [nuking, setNuking] = useState<string | null>(null);
    const run = useClearOutRun();

    const switches: ClearOutSwitches = {
        favPerformer: !view.favOff,
        clips: !view.clipsOff,
        keywords: !view.keywordsOff,
    };
    const params = new URLSearchParams({
        favPerformer: switches.favPerformer ? "1" : "0",
        clips: switches.clips ? "1" : "0",
        keywords: switches.keywords ? "1" : "0",
    }).toString();

    const { data, isLoading, error, refetch } = useQuery({
        queryKey: queryKeys.media.clearOutPile(params),
        queryFn: () => api<ClearOutPileResponse>(`/api/clear-out/pile?${params}`),
    });

    const plate = (
        <PagePlate
            eyebrow="Your verdicts, ready to go"
            title="Clearing out"
            lede="Only what you have rated goes. Nothing unseen, nothing unrated."
        />
    );

    if (isLoading) {
        return (
            <Stack gap="md">
                {plate}
                <PageLoader />
            </Stack>
        );
    }

    if (error || !data) {
        return (
            <Stack gap="md">
                {plate}
                <LoadFailed error={error} what="the piles" onRetry={() => void refetch()} />
            </Stack>
        );
    }

    const { summary, lowRes, retentionDays: retention } = data;
    const keep = (on: boolean, count: number) =>
        `${on ? "keeps" : "would keep"} ${count.toLocaleString()}`;

    return (
        <Stack gap="md">
            {plate}

            <div className={classes.cards}>
                <section className={classes.pile} aria-labelledby="thin-title">
                    <div className={classes.rule}>Your verdict</div>
                    <Group justify="space-between" wrap="nowrap" gap="xs">
                        <h2 id="thin-title" className={classes.title}>
                            Thin or worse
                        </h2>
                        <span className={classes.weight}>{formatBytes(summary.goesBytes)}</span>
                    </Group>
                    <Text size="sm" c="dimmed">
                        {summary.goes.toLocaleString()} {summary.goes === 1 ? "item" : "items"} you
                        rated 2★ or 1★. To keep one, rate it 3★ or favourite it.
                    </Text>

                    <Stack gap={6} mt="md">
                        <Text size="xs" c="dimmed">
                            Kept anyway when
                        </Text>
                        <Checkbox
                            className={reviewClasses.tick}
                            checked={switches.favPerformer}
                            onChange={(event) => apply({ favOff: !event.currentTarget.checked })}
                            label={`A favourite performer is in it · ${keep(switches.favPerformer, summary.keptFavPerformer)}`}
                        />
                        <Checkbox
                            className={reviewClasses.tick}
                            checked={switches.clips}
                            onChange={(event) => apply({ clipsOff: !event.currentTarget.checked })}
                            label={`It has clips · ${keep(switches.clips, summary.keptClips)}`}
                        />
                        <Checkbox
                            className={reviewClasses.tick}
                            checked={switches.keywords}
                            onChange={(event) =>
                                apply({ keywordsOff: !event.currentTarget.checked })
                            }
                            label={`It has keywords · ${keep(switches.keywords, summary.keptKeywords)}`}
                        />
                        {summary.keptAlways > 0 && (
                            <Text size="xs" c="dimmed">
                                {summary.keptAlways.toLocaleString()} more always stay: they are in
                                a playlist, or someone else rated them 3★+, favourited them or gave
                                them a keyword.
                            </Text>
                        )}
                    </Stack>

                    {summary.goes > 0 && (
                        <Group gap="sm" mt="md">
                            <LookThemOver view={thinView(switches)} />
                            <Button color="oxblood" onClick={() => setConfirming(true)}>
                                Send {summary.goes.toLocaleString()} to the bin…
                            </Button>
                        </Group>
                    )}
                </section>

                <section className={classes.pile} aria-labelledby="lowres-title">
                    <div className={classes.rule}>Needs a look first</div>
                    <Group justify="space-between" wrap="nowrap" gap="xs">
                        <h2 id="lowres-title" className={classes.title}>
                            Unrated, under 480
                        </h2>
                        <span className={`${classes.weight} ${classes.calm}`}>
                            {formatBytes(lowRes.bytes)}
                        </span>
                    </Group>
                    <Text size="sm" c="dimmed">
                        {lowRes.count.toLocaleString()} {lowRes.count === 1 ? "video" : "videos"}{" "}
                        you have never rated. Never cleared unseen: rate them, and Thin sends them
                        to the pile above.
                    </Text>
                    {lowRes.count > 0 && (
                        <Group gap="sm" mt="md">
                            <LookThemOver view={lowResView} />
                            <Button
                                variant="light"
                                onClick={() =>
                                    openFullScreenMode(
                                        TASTING_PATH,
                                        viewToParams({ ...DEFAULT_VIEW, ...lowResView }),
                                        (href) => router.push(href)
                                    )
                                }
                            >
                                Taste them
                            </Button>
                        </Group>
                    )}
                </section>

                <section className={classes.pile} aria-labelledby="nuke-title">
                    <div className={classes.rule}>One performer</div>
                    <h2 id="nuke-title" className={classes.title}>
                        Nuke a performer…
                    </h2>
                    <Text size="sm" c="dimmed" mb="sm">
                        Everything they are alone in, seen or not. What you rated 3★+ or favourited
                        stays, and so does anything with clips, keywords or in a playlist.
                    </Text>
                    <PerformerPicker onPick={setNuking} />
                </section>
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
