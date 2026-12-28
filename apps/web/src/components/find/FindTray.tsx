"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, Chip, Group, Loader, Stack, Tabs, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";

import { personFilter, type FindMatch, type FindMatches } from "@private-stock/core";

import { WhoIsThisPanel, type WhoIsThisSearch } from "@/components/faces/WhoIsThis";
import { Tray } from "@/components/Tray";
import { ApiError } from "@/lib/api/client";
import { matchesQuery, type Moment } from "@/lib/api/matches";
import { facetLabel } from "@/lib/facetLabels";
import { POSE_LEFT_OUT, asksForSomething, type FindChoice } from "@/lib/findChoice";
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
const chipOf = ({ person, performer }: FindChoice, performers: FindMatches["performers"]) =>
    person === "same" && performer !== null && performers.some((tag) => tag.tagId === performer)
        ? performer
        : person;
const choiceOf = (chip: string): Pick<FindChoice, "person" | "performer"> =>
    chip === ANY || chip === OTHER || chip === SAME
        ? { person: chip, performer: null }
        : { person: "same", performer: chip };

/** What a match must be like: either, both, or neither with somebody chosen below. */
const LikeChips: React.FC<{
    choice: FindChoice;
    onChoose: (next: FindChoice) => void;
}> = ({ choice, onChoose }) => (
    <Chip.Group
        multiple
        value={[...(choice.look ? ["look"] : []), ...(choice.pose ? ["pose"] : [])]}
        onChange={(on) =>
            onChoose({ ...choice, look: on.includes("look"), pose: on.includes("pose") })
        }
    >
        <Group gap="xs" role="group" aria-label="Match by" className={classes.chips}>
            <Chip value="look">Look</Chip>
            <Chip value="pose">Pose</Chip>
        </Group>
    </Chip.Group>
);

/** The pinned frame, with whose pose it is to choose where there is more than one. */
const Pinned: React.FC<{ found: FindMatches | undefined; onWho: (who: string) => void }> = ({
    found,
    onWho,
}) => {
    const picture = found?.asked.pictureUrl;
    // The outlines are placed on it, so they wait for it to have a size.
    const [drawn, setDrawn] = useState<string | null>(null);
    const people = found?.people ?? [];

    if (!picture) return <span className={classes.pinnedPicture} />;

    if (people.length < 2) {
        return (
            // eslint-disable-next-line @next/next/no-img-element -- a sprite tile
            <img className={classes.pinnedPicture} src={picture} alt="" />
        );
    }

    return (
        <div className={classes.people} role="group" aria-label="Whose pose">
            {/* eslint-disable-next-line @next/next/no-img-element -- a sprite tile */}
            <img src={picture} alt="" onLoad={() => setDrawn(picture)} />
            {/* The most prominent first, so somebody small in front of them can be pressed. */}
            {(drawn === picture ? people : []).map(({ who, box, asked }, i) => (
                <button
                    key={who}
                    type="button"
                    className={classes.person}
                    aria-label={`Person ${i + 1} of ${people.length}`}
                    aria-pressed={asked}
                    style={{
                        left: `${box.x * 100}%`,
                        top: `${box.y * 100}%`,
                        width: `${box.width * 100}%`,
                        height: `${box.height * 100}%`,
                    }}
                    onClick={() => onWho(who)}
                />
            ))}
        </div>
    );
};

const PersonChips: React.FC<{
    performers: FindMatches["performers"];
    choice: FindChoice;
    onChoose: (next: Pick<FindChoice, "person" | "performer">) => void;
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

/**
 * The matches as an ordinary set of the library's, to save, tag or play through. By look, which is
 * the only likeness the library can order by.
 */
const libraryHref = (pin: Moment, choice: FindChoice, found: FindMatches): string => {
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
    choice: FindChoice;
    onChoose: (next: FindChoice) => void;
    onPin: () => void;
    onWho: (who: string) => void;
    onTake: (match: FindMatch, card: LeapFrom) => void;
}> = ({ pin, onScreenId, choice, onChoose, onPin, onWho, onTake }) => {
    const asking = asksForSomething(choice);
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
                <Pinned found={data} onWho={onWho} />
                <Stack gap={2} align="flex-start">
                    <Text size="sm">Matches for this frame</Text>
                    {(data?.people.length ?? 0) > 1 && (
                        <Text size="xs" c="dimmed">
                            Press the person whose pose you mean.
                        </Text>
                    )}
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

            <LikeChips choice={choice} onChoose={onChoose} />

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
                    <PersonChips
                        performers={data.performers}
                        choice={choice}
                        onChoose={(next) => onChoose({ ...choice, ...next })}
                    />
                    {choice.pose && data.poseLeftOut !== null && !isPlaceholderData && (
                        <Text size="sm" c="dimmed">
                            {POSE_LEFT_OUT[data.poseLeftOut]}, so these go by look.
                        </Text>
                    )}
                    {!asking && (
                        <Text size="sm" c="dimmed">
                            Choose Look, Pose or a person to match by.
                        </Text>
                    )}
                    {asking && data.matches.length === 0 && !isPlaceholderData && (
                        <Text size="sm" c="dimmed">
                            {data.person === "any"
                                ? "Nothing else to match it with yet."
                                : "Nobody else fits. Choose Anyone, or use another frame."}
                        </Text>
                    )}
                    <div className={classes.grid} data-stale={isPlaceholderData || undefined}>
                        {(asking ? data.matches : []).map((match) => (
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
                    {asking && data.matches.length > 0 && !isPlaceholderData && (
                        <Button
                            component={Link}
                            href={libraryHref(pin, choice, data)}
                            prefetch={false}
                            variant="default"
                            h={TOUCH_TARGET}
                            style={{ alignSelf: "flex-start" }}
                        >
                            {data.used.pose
                                ? "Matches by look in the Library"
                                : "Open all in the Library"}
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
    choice: FindChoice;
    onChoose: (next: FindChoice) => void;
    /** Pin the frame on screen instead. */
    onPin: () => void;
    /** Go by this person's pose, of several in the pinned frame. */
    onWho: (who: string) => void;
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
    onWho,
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
                                onWho={onWho}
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
