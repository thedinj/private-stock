"use client";

import { useState } from "react";
import {
    Alert,
    Button,
    Group,
    Loader,
    Menu,
    Paper,
    SegmentedControl,
    Stack,
    Text,
    UnstyledButton,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import {
    matchStrength,
    type FaceReviewFace,
    type NameClue,
    type NewPerson,
    type NewPeopleDecision,
    type PersonCard,
} from "@private-stock/core";

import { NobodyGlyph, PeopleGlyph, UndoGlyph } from "@/components/media/Glyph";
import classes from "@/components/review/Review.module.scss";
import {
    useDecideNewPeople,
    useElsewhere,
    useFaceSearch,
    useFaceSearchMatches,
    useNewPeople,
    useNewPerson,
    useSetAside,
} from "@/lib/api/faces";
import { aliasWords } from "@/lib/matchedAlias";
import { useKeptState, useReviewVisit } from "@/lib/useKeptState";

import { NameBox } from "./faceControls";
import { FaceCropView } from "./FaceCropView";
import { FaceViewDrawer } from "./FaceViewDrawer";
import { MARKS, PersonCardView } from "./PersonCardView";
import {
    CardRows,
    PerformerLink,
    SAVE_BAR_ROOM,
    SOURCE_WORD,
    STRENGTH_LABEL,
    SaveBar,
    trackRecordWords,
} from "./ReviewParts";

/**
 * New people (§5f "New people"): people who match nobody known, gathered across the library. A
 * list, the most items first — a row each, with the name their items most carry — and one person
 * opened at a time, as Suggestions opens a performer: a card for each of their items, naming its
 * file; the names those items already carry, a press to choose; and the bar that names them, sets
 * them aside, groups them without a name (§6 "Mystery performers"), or says they are not one
 * person. Each is one decision in History.
 *
 * **Set aside** lists who "Not naming them" was said of, to name after all or ask about again.
 *
 * **It holds still for the visit**: the list, and what was said of each person and their cards,
 * are kept for the session (`useReviewVisit`, `useKeptState`), so leaving for an item and coming
 * Back finds them as they were. Refresh reads the list again.
 */

export type NewPeopleView = "toName" | "setAside";

const items = (n: number): string => `${n.toLocaleString()} ${n === 1 ? "item" : "items"}`;

/** "Jane · 3 of 5 · tagged, file name": a name their items carry, how often and how. */
const clueText = (clue: NameClue, of: number): string =>
    `${clue.name}${clue.matchedAlias ? ` (${aliasWords(clue.matchedAlias)})` : ""} · ${clue.items} of ${of} · ${clue.sources.map((source) => SOURCE_WORD[source]).join(", ")}`;

/** What was said of a person this visit: what their row and page say instead of asking. */
interface Done {
    said: "named" | "later" | "notOnePerson" | "askedAgain";
    tagId?: string;
    name?: string;
    count: number;
}

const doneText = (done: Done): string =>
    done.said === "named"
        ? `${done.name} on ${items(done.count)}`
        : done.said === "later"
          ? "Set aside"
          : done.said === "notOnePerson"
            ? "Not one person: left out for good"
            : "Back in New people";

/** The people a view lists, and what was said of them, kept for the visit. */
const useDone = (view: NewPeopleView, visit: number) =>
    useKeptState<Record<string, Done>>(`ps:review:newPeople:${view}:${visit}:done`, {});

/** One person as the page works on them: from New people, or a press under Set aside. */
interface Opened {
    id: string;
    items: number;
    cards: PersonCard[];
    clues: NameClue[];
    /** The known performer nearest them, short of a match: New people's alone. */
    closest?: NewPerson["closest"];
}

/** A face found elsewhere, said to be them: what naming them tags and confirms besides. */
interface Pick {
    mediaId: string;
    faceIds: string[];
    shownFaceId: string;
}

/** How many found elsewhere are shown at first, and how many more each "More" shows. */
const ELSEWHERE_STEP = 24;

/**
 * Where else they are seen (§5f "Elsewhere"): the faces across the library most like theirs, on
 * items not among theirs, best first — searched from their stored faces when the page opens. A
 * face confirmed as somebody, or on an item tagged with somebody, says so: often who they are. A
 * press says a face is them too, and naming them tags that item and confirms that person with the
 * rest; nothing pressed is nothing said.
 */
const Elsewhere: React.FC<{
    personId: string;
    visit: number;
    faceIds: string[];
    size: number;
    picks: Record<string, Pick>;
    onPick: (faceId: string, pick: Pick | null) => void;
    /** Once they are named or set aside: shown, no longer pressed. */
    settled: boolean;
    onPlay: (face: FaceReviewFace) => void;
}> = ({ personId, visit, faceIds, size, picks, onPick, settled, onPlay }) => {
    const started = useElsewhere(personId, visit, faceIds);
    const search = useFaceSearch(started.data?.id ?? null);
    const done = search.data?.state === "done";
    const found = useFaceSearchMatches(done ? started.data!.id : null, done ? 0 : null);
    const [shown, setShown] = useState(ELSEWHERE_STEP);
    const failure =
        started.error?.message ?? (search.data?.state === "failed" ? search.data.error : null);
    const matches = found.data?.matches ?? [];

    return (
        <Stack gap="xs">
            <Text size="sm" fw={600}>
                Elsewhere{" "}
                <Text span size="xs" c="dimmed" fw={400}>
                    — the faces most like theirs on other items. Press one that is them too.
                </Text>
            </Text>
            {failure ? (
                <Text size="sm" c="oxblood.4">
                    Could not look: {failure}
                </Text>
            ) : !found.data ? (
                <Group gap="sm">
                    <Loader size="xs" />
                    <Text size="sm" c="dimmed">
                        Looking across the library…
                    </Text>
                </Group>
            ) : matches.length === 0 ? (
                <Text size="sm" c="dimmed">
                    Nobody like them anywhere else.
                </Text>
            ) : (
                <>
                    <CardRows>
                        {matches.slice(0, shown).map((match) => {
                            const id = match.face.id;
                            const picked = picks[id] !== undefined;
                            const strength = STRENGTH_LABEL[matchStrength(match.score)];
                            const who = match.confirmed
                                ? `Confirmed: ${match.confirmed.name}`
                                : match.performers.length > 0
                                  ? `Tagged: ${match.performers.map((tag) => tag.name).join(", ")}`
                                  : null;

                            return (
                                <PersonCardView
                                    key={id}
                                    face={match.face}
                                    others={match.others}
                                    size={size}
                                    mark={picked ? MARKS.them : MARKS.open}
                                    look={picked ? "chosen" : "plain"}
                                    caption={strength}
                                    label={`${match.file.name}: ${picked ? "them too" : "nothing said"}`}
                                    // Somebody else's already: said elsewhere, and corrected there.
                                    onPress={
                                        settled || match.confirmed
                                            ? undefined
                                            : () =>
                                                  onPick(
                                                      id,
                                                      picked
                                                          ? null
                                                          : {
                                                                mediaId: match.face.mediaId,
                                                                faceIds: match.faceIds,
                                                                shownFaceId: id,
                                                            }
                                                  )
                                    }
                                    onPlay={onPlay}
                                    file={match.file}
                                    note={
                                        who && (
                                            <Text
                                                size="xs"
                                                c="brass.4"
                                                style={{ overflowWrap: "anywhere" }}
                                            >
                                                {who}
                                            </Text>
                                        )
                                    }
                                />
                            );
                        })}
                    </CardRows>
                    {matches.length > shown && (
                        <Button
                            variant="subtle"
                            h={44}
                            onClick={() => setShown((current) => current + ELSEWHERE_STEP)}
                            style={{ alignSelf: "center" }}
                        >
                            More
                        </Button>
                    )}
                </>
            )}
        </Stack>
    );
};

const PersonWork: React.FC<{
    person: Opened;
    view: NewPeopleView;
    visit: number;
    nextId: string | null;
    onPerson: (id: string | null) => void;
}> = ({ person, view, visit, nextId, onPerson }) => {
    const isPhone = useMediaQuery("(max-width: 48em)");
    const size = isPhone ? 96 : 112;
    const decide = useDecideNewPeople(visit);
    const [done, setDone] = useDone(view, visit);
    // Pressed: left out of what is said. Kept for the visit.
    const [left, setLeft] = useKeptState<string[]>(
        `ps:review:newPeople:${view}:${visit}:${person.id}:left`,
        []
    );
    const [picked, setPicked] = useState<NameClue | null>(null);
    // Faces found elsewhere said to be them too: named with them. Kept for the visit.
    const [picks, setPicks] = useKeptState<Record<string, Pick>>(
        `ps:review:newPeople:${view}:${visit}:${person.id}:elsewhere`,
        {}
    );
    const found = Object.values(picks);
    const [viewing, setViewing] = useState<FaceReviewFace | null>(null);
    const said = done[person.id];
    const chosen = person.cards.filter((card) => !left.includes(card.id));
    const people = chosen.map((card) => ({
        mediaId: card.mediaId,
        faceIds: card.faceIds,
        shownFaceId: card.face.id,
    }));

    // Naming covers what was found elsewhere too; nothing else does.
    const naming = [...people, ...found];
    const run = (decision: NewPeopleDecision, then: (named: Done) => void) =>
        decide.mutate(decision, {
            onSuccess: (result) =>
                then({
                    said:
                        decision.action === "name"
                            ? "named"
                            : decision.action === "later"
                              ? "later"
                              : decision.action === "notOnePerson"
                                ? "notOnePerson"
                                : "askedAgain",
                    tagId: result.tagId ?? undefined,
                    name: result.name ?? undefined,
                    count: decision.people.length,
                }),
        });
    const settle = (next: Done) => setDone((current) => ({ ...current, [person.id]: next }));
    const busy = (action: string): boolean =>
        decide.isPending && decide.variables?.action === action;

    return (
        <Stack gap="md" pb={SAVE_BAR_ROOM} className={classes.breakNames}>
            <Group gap="sm" justify="space-between" wrap="wrap">
                <Button variant="subtle" color="gray" h={44} onClick={() => onPerson(null)}>
                    ← {view === "setAside" ? "Set aside" : "Everyone"}
                </Button>
                {nextId && (
                    <Button variant="subtle" color="gray" h={44} onClick={() => onPerson(nextId)}>
                        Next person ›
                    </Button>
                )}
            </Group>

            <Text size="sm" c="dimmed">
                {view === "setAside" ? "Set aside" : "Somebody nobody has named"}, on{" "}
                {items(person.items)}. Every card starts as them: press one that is somebody else to
                leave it out. &ldquo;Look&rdquo; shows the frame, the full frame from the original,
                and Who is this? at that moment.
            </Text>

            {person.closest && (
                <Text size="sm" c="dimmed">
                    Closest known: {person.closest.name}.{" "}
                    {trackRecordWords(
                        person.closest.kind,
                        person.closest.score,
                        person.closest.second
                    )}
                    .
                </Text>
            )}

            {person.clues.length > 0 && !said && (
                <Stack gap={6}>
                    <Text size="xs" c="dimmed">
                        Names their items already carry — press one to name them so:
                    </Text>
                    <Group gap={6} wrap="wrap">
                        {person.clues.slice(0, 6).map((clue) => (
                            <Button
                                key={clue.tagId}
                                variant={picked?.tagId === clue.tagId ? "filled" : "light"}
                                color="brass"
                                size="compact-sm"
                                mih={36}
                                styles={{ label: { whiteSpace: "normal" } }}
                                onClick={() =>
                                    setPicked((current) =>
                                        current?.tagId === clue.tagId ? null : clue
                                    )
                                }
                            >
                                {clueText(clue, person.items)}
                            </Button>
                        ))}
                    </Group>
                </Stack>
            )}

            <CardRows>
                {person.cards.map((card) => {
                    const out = left.includes(card.id);

                    return (
                        <PersonCardView
                            key={card.id}
                            face={card.face}
                            others={card.others}
                            size={size}
                            mark={said ? MARKS.open : out ? MARKS.notThem : MARKS.them}
                            look={said ? "plain" : out ? "faded" : "chosen"}
                            caption={card.kind === "image" ? "Photo" : `${card.moments} moments`}
                            label={`${card.file.name}: ${out ? "left out" : "this person"}`}
                            onPress={
                                said
                                    ? undefined
                                    : () =>
                                          setLeft((current) =>
                                              current.includes(card.id)
                                                  ? current.filter((id) => id !== card.id)
                                                  : [...current, card.id]
                                          )
                            }
                            onPlay={setViewing}
                            file={card.file}
                        />
                    );
                })}
            </CardRows>

            <Elsewhere
                personId={person.id}
                visit={visit}
                faceIds={person.cards.flatMap((card) => card.faceIds)}
                size={size}
                picks={picks}
                onPick={(faceId, pick) =>
                    setPicks((current) => {
                        const next = { ...current };

                        if (pick) next[faceId] = pick;
                        else delete next[faceId];

                        return next;
                    })
                }
                settled={said !== undefined}
                onPlay={setViewing}
            />

            <SaveBar failure={decide.error?.message ?? null}>
                {said ? (
                    <Group gap="sm" justify="space-between" wrap="wrap">
                        <Text size="sm">
                            ✓ {doneText(said)}
                            {said.tagId && said.name && (
                                <>
                                    {". Open "}
                                    <PerformerLink tagId={said.tagId} name={said.name} />
                                </>
                            )}
                        </Text>
                        <Button
                            color="brass"
                            h={44}
                            onClick={() => onPerson(nextId)}
                            style={{ maxWidth: "100%" }}
                        >
                            {nextId ? "Next person ›" : "Back to the list"}
                        </Button>
                    </Group>
                ) : (
                    <>
                        <Group gap="xs" justify="space-between" wrap="nowrap">
                            <Text size="sm" c="dimmed">
                                {chosen.length} of {items(person.cards.length)}
                                {found.length > 0 && ` + ${found.length} found elsewhere`}
                            </Text>
                            <Menu position="top-end" withinPortal>
                                <Menu.Target>
                                    <Button
                                        variant="subtle"
                                        color="gray"
                                        h={44}
                                        aria-label="More"
                                        disabled={decide.isPending}
                                    >
                                        ⋯
                                    </Button>
                                </Menu.Target>
                                <Menu.Dropdown>
                                    {view === "setAside" ? (
                                        <Menu.Item
                                            leftSection={<UndoGlyph size={16} />}
                                            disabled={chosen.length === 0}
                                            onClick={() =>
                                                run({ action: "askAgain", people }, settle)
                                            }
                                        >
                                            Ask again — back among New people
                                        </Menu.Item>
                                    ) : (
                                        <Menu.Item
                                            leftSection={<NobodyGlyph size={16} />}
                                            // All of them as read, not only those ticked: the
                                            // rest would be gathered and asked about again.
                                            onClick={() =>
                                                run(
                                                    {
                                                        action: "later",
                                                        people: person.cards.map((card) => ({
                                                            mediaId: card.mediaId,
                                                            faceIds: card.faceIds,
                                                            shownFaceId: card.face.id,
                                                        })),
                                                    },
                                                    settle
                                                )
                                            }
                                        >
                                            Not naming them — set aside
                                        </Menu.Item>
                                    )}
                                    <Menu.Item
                                        leftSection={<PeopleGlyph size={16} />}
                                        color="oxblood"
                                        disabled={chosen.length === 0}
                                        onClick={() =>
                                            run({ action: "notOnePerson", people }, settle)
                                        }
                                    >
                                        Not one person — several, or faces turned away
                                    </Menu.Item>
                                </Menu.Dropdown>
                            </Menu>
                        </Group>
                        {picked && (
                            <Button
                                color="brass"
                                mih={44}
                                h="auto"
                                maw="100%"
                                styles={{ label: { whiteSpace: "normal", textAlign: "start" } }}
                                loading={busy("name")}
                                disabled={chosen.length === 0}
                                onClick={() =>
                                    run(
                                        {
                                            action: "name",
                                            performer: { by: "id", tagId: picked.tagId },
                                            people: naming,
                                        },
                                        settle
                                    )
                                }
                            >
                                Tag {items(naming.length)} as {picked.name}
                            </Button>
                        )}
                        <Button
                            variant="default"
                            h={44}
                            loading={
                                decide.isPending &&
                                decide.variables?.action === "name" &&
                                decide.variables.performer.by === "unnamed"
                            }
                            disabled={chosen.length === 0 || decide.isPending}
                            onClick={() =>
                                run(
                                    {
                                        action: "name",
                                        performer: { by: "unnamed" },
                                        people: naming,
                                    },
                                    settle
                                )
                            }
                            style={{ alignSelf: "flex-start" }}
                        >
                            Group without a name
                        </Button>
                        <NameBox
                            busy={busy("name")}
                            disabled={chosen.length === 0}
                            action={(name) => `Tag ${items(naming.length)} as ${name}`}
                            onName={(name) =>
                                run(
                                    {
                                        action: "name",
                                        performer: { by: "name", name },
                                        people: naming,
                                    },
                                    settle
                                )
                            }
                        />
                    </>
                )}
            </SaveBar>

            <FaceViewDrawer face={viewing} onClose={() => setViewing(null)} />
        </Stack>
    );
};

/** A row of the list: their face, how many items, and the name their items most carry. */
const PersonRow: React.FC<{
    face: FaceReviewFace;
    title: string;
    clue: string | null;
    done: Done | undefined;
    onOpen: () => void;
}> = ({ face, title, clue, done, onOpen }) => (
    <UnstyledButton onClick={onOpen} style={{ display: "block" }}>
        <Paper withBorder radius="md" p="xs" style={{ opacity: done ? 0.6 : 1 }}>
            <Group gap="sm" wrap="nowrap">
                <FaceCropView crop={face.crop} size={56} />
                <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm" fw={500}>
                        {title}
                    </Text>
                    {done ? (
                        <Text size="xs" c="brass.4">
                            ✓ {doneText(done)}
                        </Text>
                    ) : (
                        clue && (
                            <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>
                                {clue}
                            </Text>
                        )
                    )}
                </Stack>
                <Text c="dimmed" aria-hidden>
                    ›
                </Text>
            </Group>
        </Paper>
    </UnstyledButton>
);

/** The next person in the list after `id` with nothing said of them yet. */
const nextOf = (ids: readonly string[], id: string, done: Record<string, Done>): string | null =>
    ids.slice(ids.indexOf(id) + 1).find((other) => !done[other]) ?? null;

const ToName: React.FC<{
    visit: number;
    person: string | null;
    onPerson: (id: string | null) => void;
}> = ({ visit, person, onPerson }) => {
    const list = useNewPeople(visit);
    const opened = useNewPerson(person, visit);
    const [done] = useDone("toName", visit);
    const rows = list.data?.pages.flatMap((page) => page.people) ?? [];
    const total = list.data?.pages[0]?.total;

    if (person) {
        if (opened.isPending) return <Loader size="sm" />;

        if (opened.isError) {
            return (
                <Stack gap="sm">
                    <Alert color="oxblood" variant="light">
                        {opened.error.message}
                    </Alert>
                    <Button
                        variant="subtle"
                        color="gray"
                        h={44}
                        onClick={() => onPerson(null)}
                        style={{ alignSelf: "flex-start" }}
                    >
                        ← Everyone
                    </Button>
                </Stack>
            );
        }

        return (
            <PersonWork
                key={person}
                person={opened.data}
                view="toName"
                visit={visit}
                nextId={nextOf(
                    rows.map((row) => row.id),
                    person,
                    done
                )}
                onPerson={onPerson}
            />
        );
    }

    if (list.isPending) return <Loader size="sm" />;

    if (list.isError) {
        return (
            <Alert color="oxblood" variant="light">
                {list.error.message}
            </Alert>
        );
    }

    if (rows.length === 0) {
        return (
            <Text size="sm" c="dimmed">
                Nobody new to name. New people appear as faces are read, once the same stranger is
                seen on three items.
            </Text>
        );
    }

    return (
        <Stack gap="xs">
            {total !== undefined && (
                <Text size="xs" c="dimmed">
                    {total.toLocaleString()} in all, the most items first.
                </Text>
            )}
            {rows.map((row) => (
                <PersonRow
                    key={row.id}
                    face={row.face}
                    title={`On ${items(row.items)}`}
                    clue={row.clue ? clueText(row.clue, row.items) : null}
                    done={done[row.id]}
                    onOpen={() => onPerson(row.id)}
                />
            ))}
            {list.hasNextPage && (
                <Button
                    variant="subtle"
                    h={44}
                    loading={list.isFetchingNextPage}
                    onClick={() => void list.fetchNextPage()}
                    style={{ alignSelf: "center" }}
                >
                    More
                </Button>
            )}
        </Stack>
    );
};

const SetAside: React.FC<{
    visit: number;
    person: string | null;
    onPerson: (id: string | null) => void;
}> = ({ visit, person, onPerson }) => {
    const list = useSetAside(visit);
    const [done] = useDone("setAside", visit);
    const presses = list.data?.pages.flatMap((page) => page.people) ?? [];

    if (list.isPending) return <Loader size="sm" />;

    if (list.isError) {
        return (
            <Alert color="oxblood" variant="light">
                {list.error.message}
            </Alert>
        );
    }

    if (person) {
        const press = presses.find((each) => each.id === person);

        if (!press) {
            return (
                <Stack gap="sm">
                    <Text size="sm" c="dimmed">
                        They are not set aside any more, or not among those read. Back to the list.
                    </Text>
                    <Button
                        variant="subtle"
                        color="gray"
                        h={44}
                        onClick={() => onPerson(null)}
                        style={{ alignSelf: "flex-start" }}
                    >
                        ← Set aside
                    </Button>
                </Stack>
            );
        }

        return (
            <PersonWork
                key={person}
                person={{ ...press, items: press.cards.length }}
                view="setAside"
                visit={visit}
                nextId={nextOf(
                    presses.map((each) => each.id),
                    person,
                    done
                )}
                onPerson={onPerson}
            />
        );
    }

    if (presses.length === 0) {
        return (
            <Text size="sm" c="dimmed">
                Nobody is set aside. &ldquo;Not naming them&rdquo; puts somebody here, to name later
                or ask about again.
            </Text>
        );
    }

    return (
        <Stack gap="xs">
            {presses.flatMap((press) => {
                const [first] = press.cards;

                return first
                    ? [
                          <PersonRow
                              key={press.id}
                              face={first.face}
                              title={`On ${items(press.cards.length)} · set aside ${new Date(
                                  press.decidedAt.replace(" ", "T") + "Z"
                              ).toLocaleDateString()}`}
                              clue={
                                  press.clues[0]
                                      ? clueText(press.clues[0], press.cards.length)
                                      : null
                              }
                              done={done[press.id]}
                              onOpen={() => onPerson(press.id)}
                          />,
                      ]
                    : [];
            })}
            {list.hasNextPage && (
                <Button
                    variant="subtle"
                    h={44}
                    loading={list.isFetchingNextPage}
                    onClick={() => void list.fetchNextPage()}
                    style={{ alignSelf: "center" }}
                >
                    More
                </Button>
            )}
        </Stack>
    );
};

export const NewPeopleSheet: React.FC<{
    view: NewPeopleView;
    onView: (view: NewPeopleView) => void;
    /** The person open, by the list's id for them; null for the list. */
    person: string | null;
    onPerson: (id: string | null) => void;
}> = ({ view, onView, person, onPerson }) => {
    const [visit, renew] = useReviewVisit("newPeople");

    return (
        <Stack gap="md">
            {!person && (
                <Group gap="sm" justify="space-between" wrap="wrap">
                    <SegmentedControl
                        value={view}
                        onChange={(value) => onView(value as NewPeopleView)}
                        color="brass"
                        data={[
                            { value: "toName", label: "To name" },
                            { value: "setAside", label: "Set aside" },
                        ]}
                    />
                    <Button variant="subtle" color="gray" h={44} onClick={renew}>
                        Refresh
                    </Button>
                </Group>
            )}

            {!person && view === "toName" && (
                <Text size="sm" c="dimmed">
                    People who match nobody known, seen on three or more items. Open one to name
                    them: their items are tagged and their face learned, so the rest of theirs are
                    suggested.
                </Text>
            )}

            {view === "toName" ? (
                <ToName visit={visit} person={person} onPerson={onPerson} />
            ) : (
                <SetAside visit={visit} person={person} onPerson={onPerson} />
            )}
        </Stack>
    );
};
