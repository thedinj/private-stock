"use client";

import { useLayoutEffect, useRef } from "react";
import Link from "next/link";
import { Button, Chip, Group, Loader, Stack, Tabs, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";

import { personFilter, type FindMatch, type FindMatches } from "@private-stock/core";

import { WhoIsThisPanel, type WhoIsThisSearch } from "@/components/faces/WhoIsThis";
import { Tray } from "@/components/Tray";
import { ApiError } from "@/lib/api/client";
import { matchesQuery, type Moment } from "@/lib/api/matches";
import { facetLabel } from "@/lib/facetLabels";
import type { FindPersonChoice } from "@/lib/findPerson";
import { findVisit } from "@/lib/findVisit";
import { DEFAULT_VIEW, viewToParams } from "@/lib/libraryQuery";
import { wentBy, type LeapFrom } from "@/lib/useLeaps";
import { TOUCH_TARGET } from "@/theme";

import classes from "./Find.module.scss";

/**
 * Find (§5e "Find and leap"): what matches one pinned frame, and for administrators who is in it.
 *
 * The frame stays as it was when the tray opened, so watching a match does not change what the
 * rest are matches for; "Use the frame on screen" moves it on.
 */

const ANY = "any";
const OTHER = "other";
const SAME = "same";

/** The person choice as one value of a row of chips, and back. */
const chipOf = ({ person, performer }: FindPersonChoice, performers: FindMatches["performers"]) =>
    person === "same" && performer !== null && performers.some((tag) => tag.tagId === performer)
        ? performer
        : person;
const choiceOf = (chip: string): FindPersonChoice =>
    chip === ANY || chip === OTHER || chip === SAME
        ? { person: chip, performer: null }
        : { person: "same", performer: chip };

const PersonChips: React.FC<{
    performers: FindMatches["performers"];
    choice: FindPersonChoice;
    onChoose: (next: FindPersonChoice) => void;
}> = ({ performers, choice, onChoose }) => {
    const label = facetLabel("performer");

    if (performers.length === 0) {
        return (
            <Text size="sm" c="dimmed">
                {label}: nobody is tagged here, so these could be anyone.
            </Text>
        );
    }

    const [first] = performers;
    const several = performers.length > 1;
    const chip = chipOf(choice, performers);

    return (
        <Chip.Group
            // One performer is who "the same" means, whether they were picked by name or not.
            value={!several && choice.person === "same" ? first.tagId : chip}
            onChange={(value) =>
                onChoose(
                    // By name only where there is a choice: alone, "the same" follows a leap on
                    // to whoever is tagged there.
                    !several && value === first.tagId ? choiceOf(SAME) : choiceOf(value as string)
                )
            }
        >
            <Group gap="xs" role="group" aria-label={label} className={classes.chips}>
                <Chip value={ANY}>Anyone</Chip>
                {several && <Chip value={SAME}>Any of them</Chip>}
                {performers.map((tag) => (
                    <Chip key={tag.tagId} value={tag.tagId}>
                        {tag.name}
                    </Chip>
                ))}
                <Chip value={OTHER}>Someone else</Chip>
            </Group>
        </Chip.Group>
    );
};

/** The matches as an ordinary set of the library's, to save, tag or play through. */
const libraryHref = (pin: Moment, choice: FindPersonChoice, found: FindMatches): string => {
    const named = found.performers.filter((tag) => tag.tagId === choice.performer);
    const { tags, notTags, groups } = personFilter(
        found.person,
        (found.person === "same" && named.length > 0 ? named : found.performers).map(
            (tag) => tag.tagId
        )
    );

    return `/?${viewToParams({
        ...DEFAULT_VIEW,
        mode: "grid",
        like: pin.atMs === null ? pin.id : `${pin.id}@${pin.atMs}`,
        tags: tags ?? [],
        notTags: notTags ?? [],
        groups: groups ?? [],
    }).toString()}`;
};

const Matches: React.FC<{
    pin: Moment;
    onScreenId: string;
    choice: FindPersonChoice;
    onChoose: (next: FindPersonChoice) => void;
    onPin: () => void;
    onTake: (match: FindMatch, card: LeapFrom) => void;
}> = ({ pin, onScreenId, choice, onChoose, onPin, onTake }) => {
    const { data, isError, error, isPending, isPlaceholderData } = useQuery(
        matchesQuery(pin, choice)
    );

    // The same grid under each item taken from it, so it is left where it was scrolled to.
    const top = useRef<HTMLDivElement>(null);
    const scroller = () => top.current?.closest<HTMLElement>("[role=dialog]") ?? null;

    useLayoutEffect(() => {
        scroller()?.scrollTo({ top: findVisit.scrolled });
    }, []);

    return (
        <Stack gap="sm" pt="sm" ref={top}>
            <div className={classes.pinned}>
                {data?.asked.pictureUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a sprite tile
                    <img className={classes.pinnedPicture} src={data.asked.pictureUrl} alt="" />
                ) : (
                    <span className={classes.pinnedPicture} />
                )}
                <Stack gap={2} align="flex-start">
                    <Text size="sm">Matches for this frame</Text>
                    <Button
                        variant="subtle"
                        color="brass"
                        size="compact-sm"
                        mih={TOUCH_TARGET}
                        px={0}
                        onClick={onPin}
                    >
                        Use the frame on screen
                    </Button>
                </Stack>
            </div>

            {isError ? (
                <Text size="sm">
                    {error instanceof ApiError
                        ? error.displayMessage
                        : "The matches didn't load. Try again."}
                </Text>
            ) : isPending ? (
                <Group justify="center" p="md">
                    <Loader size="sm" color="brass" />
                </Group>
            ) : (
                <>
                    <PersonChips performers={data.performers} choice={choice} onChoose={onChoose} />
                    {data.matches.length === 0 && !isPlaceholderData && (
                        <Text size="sm" c="dimmed">
                            {data.person === "any"
                                ? "Nothing else to match it with yet."
                                : "Nobody else fits. Choose Anyone, or use another frame."}
                        </Text>
                    )}
                    <div className={classes.grid} data-stale={isPlaceholderData || undefined}>
                        {data.matches.map((match) => (
                            <button
                                key={match.id}
                                type="button"
                                className={classes.match}
                                aria-current={match.id === onScreenId || undefined}
                                title={match.title}
                                onClick={() => {
                                    findVisit.scrolled = scroller()?.scrollTop ?? 0;
                                    onTake(match, {
                                        pictureUrl: data.asked.pictureUrl,
                                        ...wentBy(data, choice),
                                    });
                                }}
                            >
                                {match.pictureUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element -- a sprite tile
                                    <img
                                        src={match.pictureUrl}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                    />
                                ) : (
                                    <span className={classes.blank} />
                                )}
                                <Text size="xs" mt={4} truncate>
                                    {match.title}
                                </Text>
                            </button>
                        ))}
                    </div>
                    {data.matches.length > 0 && !isPlaceholderData && (
                        <Button
                            component={Link}
                            href={libraryHref(pin, choice, data)}
                            prefetch={false}
                            variant="default"
                            h={TOUCH_TARGET}
                            style={{ alignSelf: "flex-start" }}
                        >
                            Open all in the Library
                        </Button>
                    )}
                </>
            )}
        </Stack>
    );
};

export const FindTray: React.FC<{
    /** The frame the matches are for; null while it is closed. */
    pin: Moment | null;
    onScreenId: string;
    choice: FindPersonChoice;
    onChoose: (next: FindPersonChoice) => void;
    /** Pin the frame on screen instead. */
    onPin: () => void;
    onTake: (match: FindMatch, card: LeapFrom) => void;
    onClose: () => void;
    /** Which of the two this room and this person have. */
    offers: { matches: boolean; who: boolean };
    who: WhoIsThisSearch;
    onAskWho: () => void;
    /** From who is this back to the matches. */
    onMatches: () => void;
    onNamed: (performer: { tagId: string; name: string }) => void;
}> = ({
    pin,
    onScreenId,
    choice,
    onChoose,
    onPin,
    onTake,
    onClose,
    offers,
    who,
    onAskWho,
    onMatches,
    onNamed,
}) => (
    <Tray opened={pin !== null} onClose={onClose} title={offers.matches ? "Find" : "Who is this?"}>
        {() =>
            pin && (
                <Tabs
                    value={who.opened ? "who" : "matches"}
                    onChange={(tab) => (tab === "who" ? onAskWho() : onMatches())}
                    color="brass"
                    keepMounted={false}
                >
                    {offers.matches && offers.who && (
                        <Tabs.List grow>
                            <Tabs.Tab value="matches" mih={TOUCH_TARGET}>
                                Matches
                            </Tabs.Tab>
                            <Tabs.Tab value="who" mih={TOUCH_TARGET}>
                                Who is this?
                            </Tabs.Tab>
                        </Tabs.List>
                    )}
                    {offers.matches && (
                        <Tabs.Panel value="matches">
                            <Matches
                                pin={pin}
                                onScreenId={onScreenId}
                                choice={choice}
                                onChoose={onChoose}
                                onPin={onPin}
                                onTake={onTake}
                            />
                        </Tabs.Panel>
                    )}
                    <Tabs.Panel value="who" pt="sm">
                        <WhoIsThisPanel search={who} onNamed={onNamed} />
                    </Tabs.Panel>
                </Tabs>
            )
        }
    </Tray>
);
