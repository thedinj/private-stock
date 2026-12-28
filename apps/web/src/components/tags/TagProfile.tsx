"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Anchor, Box, Button, Center, Group, Loader, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import { isDescribedKind, tagProfileKind } from "@private-stock/core";

import { KeyTip } from "@/components/KeyTip";
import { LoadFailed } from "@/components/LoadFailed";
import { PlayMenu } from "@/components/PlayMenu";
import { SamePersonLine } from "@/components/samePerson/SamePersonLine";
import { GlobeGlyph, ListGlyph, PencilGlyph, PlusGlyph } from "@/components/media/Glyph";
import { roomRuns } from "@/lib/activeDomain";
import { useAuth } from "@/lib/api/AuthProvider";
import { useTagPrints, useTagProfile } from "@/lib/api/tags";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { parseView, untaggedMentionsHref } from "@/lib/libraryQuery";
import { usePlayFromTop } from "@/lib/playFromTop";
import { useRememberedHref } from "@/lib/rememberedPages";
import { isTypingTarget } from "@/lib/typingTarget";
import { useTagSeed } from "@/lib/useTagSeed";

import { isSharedKeyword } from "./SharedMark";
import { TagHeart } from "./TagHeart";
import { CompanionsSection } from "./CompanionsSection";
import { DescribedTagsSection } from "./DescribedTagsSection";
import { TagClipsShelf } from "./TagClipsShelf";
import { NameThemDialog } from "./TagDialogs";
import { TagEditPanel } from "./TagEditPanel";
import { TagKeywordEditor } from "./TagKeywordEditor";
import { TagLedger } from "./TagLedger";
import { TagPrints } from "./TagPrints";
import { TagPictureInset } from "./TagPictureInset";
import { TagPicturePicker } from "./TagPicturePicker";
import { TagShelves } from "./TagShelves";
import {
    useWebSearchAvailable,
    WebSearchButton,
    WebSearchSheet,
    webSearchTitle,
} from "./WebSearch";
import classes from "./TagProfile.module.scss";

/**
 * One tag's own page: a person, a source, a keyword (§6 "Tags"). One page for every kind: only
 * the picture's shape differs.
 *
 * What the browse row's name leads to, and the answer to "show me Dad". Three prints of theirs
 * beside the name (`TagPrints`), a ledger of its facts as ways straight into the grid, the set put on screen as a
 * tasting or a showcase, and shelves -- Recently added, three more drawn for the day, its photos
 * (`TagShelves`, §6 "A tag's shelves"). The whole set is always one click away -- this page is a
 * way in, not a second grid.
 *
 * Then what else is on its items -- people, sources, keywords -- because that is the next
 * question: below the shelves, and fetched on its own once it nears the viewport
 * (`CompanionsSection`, §6 "Found with").
 *
 * The actions are a bar under the window, which stays at the top of a wide screen as the shelves
 * scroll, and on a phone is equal buttons in one row that scroll away (§6 "The tag page's
 * header"). Play is the one filled button; Edit and Organise are as near as each other, because
 * they are wanted as often. The counts are the way into the grid, so there is no See all beside
 * them. The heart sits by the name -- it is about who this is, not something to do with the set
 * -- and answers to `h` as an item's does (§6 "Favourite tags"): one key for "I like this"
 * wherever there is one thing on screen to like.
 */

export const TagProfile: React.FC<{ tagId: string }> = ({ tagId }) => {
    const router = useRouter();
    const { hasScope } = useAuth();
    const { seed } = useTagSeed();
    const { data, error, isLoading, refetch } = useTagProfile(tagId, seed);
    // Asked for beside the page rather than after it: `TagPrints`, which draws them, is not on
    // screen until the page has answered.
    const { seed: printsSeed } = useTagSeed("prints");
    useTagPrints(tagId, printsSeed);
    const [editing, setEditing] = useState(false);
    const [choosingPicture, setChoosingPicture] = useState(false);
    const [searching, setSearching] = useState(false);
    const [naming, setNaming] = useState(false);
    const [addingKeywords, setAddingKeywords] = useState(false);
    const hasEngines = useWebSearchAvailable(data?.tag.kind);
    const hasLinks = (data?.tag.links?.length ?? 0) > 0;
    /** An administrator keeps the way in when there are no engines: it leads to adding one. */
    const searchable =
        data !== undefined &&
        (hasLinks || (!data.tag.unnamed && (hasEngines || hasScope("admin"))));
    const [done, setDone] = useState<string | null>(null);
    const playFromTop = usePlayFromTop();
    /** The scss's phone: the actions are equal buttons, each its glyph over its name. */
    const touch = useMediaQuery("(max-width: 48em)") ?? false;
    const loaded = data !== undefined;

    /**
     * e to edit and w for the web; the heart answers to its own h (`TagHeart`). An effect because a key
     * binding is a subscription to the window, not a fetch; it steps aside for typing -- the edit
     * panel is mostly text boxes -- and for a held key, which would otherwise flicker the mark.
     */
    useEffect(() => {
        if (!loaded) {
            return;
        }

        const listener = (event: KeyboardEvent) => {
            if (
                !["e", "w"].includes(event.key) ||
                event.repeat ||
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                isTypingTarget(event.target)
            ) {
                return;
            }

            // Not over a dialogue, which either would open on top of.
            if (document.querySelector('[aria-modal="true"]')) return;
            if (event.key === "w" && !searchable) return;

            event.preventDefault();
            if (event.key === "w") {
                setSearching(true);
            } else {
                setEditing(true);
            }
        };

        window.addEventListener("keydown", listener);

        return () => window.removeEventListener("keydown", listener);
    }, [loaded, searchable]);

    /**
     * Back to the list as it was left, not its plain address (§14b): the search, sort and
     * pictures you opened this tag from. All four up front, because hooks cannot wait for the
     * tag's kind to load.
     */
    const browseHref: Record<string, string> = {
        performer: useRememberedHref("/tags/performers"),
        source: useRememberedHref("/tags/sources"),
        tag: useRememberedHref("/tags/keywords"),
    };

    if (error) {
        return <LoadFailed error={error} what="this tag" onRetry={() => void refetch()} />;
    }

    if (isLoading || !data) {
        return (
            <Center h={320}>
                <Loader size="sm" color="brass" />
            </Center>
        );
    }

    const { tag, shelves } = data;
    const scope = tag.private ? "private" : "public";
    const total = data.videoCount + data.imageCount;
    /**
     * The set this page puts on screen: the tag's videos, or its photos when it has none, as the
     * server chose for the shelves (§14e "Videos unless you ask"). The tasting, the showcase and
     * every "see all" take it, so none of them opens on the photos of a tag that has videos --
     * those are on the counts beside the name.
     */
    const kind = tagProfileKind(data);
    const setParams = new URLSearchParams({ view: "grid", tags: tag.id });
    if (kind === "image") setParams.set("kind", "image");
    /** The day's "With …" shelf, if it drew one, keeps its companion out of "Found with". */
    const shelved = shelves.some((shelf) => shelf.id === "with")
        ? new Set(shelves.flatMap((shelf) => shelf.items.map((item) => item.id)))
        : null;
    const back = browseHref[tag.kind] ?? "/tags";
    const onKind = (of: "performer" | "source"): number =>
        data.describes.find((each) => each.kind === of)?.total ?? 0;
    const describes =
        data.describes.length > 0
            ? { performer: onKind("performer"), source: onKind("source") }
            : undefined;
    /**
     * Their confirmed faces are offered as pictures to an administrator, for a library performer:
     * faces are confirmed for the library, and only administrators confirm them (§5f).
     */
    const facesToChoose = tag.kind === "performer" && !tag.private && hasScope("admin");
    /**
     * Organise is a button only where it opens real work -- a library performer's suggestions and
     * faces, for an administrator, the same test as the faces above, or a library source's text
     * read on screen (§5d), in a room that reads screens. Anywhere else its page held one link,
     * Find untagged, so the bar offers that link directly (`TagOrganise`).
     */
    const organises =
        facesToChoose ||
        (tag.kind === "source" && !tag.private && hasScope("admin") && roomRuns("ocr"));
    /** With no picture of its own, one of its items stands in, as it did on the browse tile. */
    const standIn = data.standIn?.coverUrl
        ? { ...data.standIn, coverUrl: data.standIn.coverUrl }
        : null;

    return (
        <Box>
            <Box className={`${classes.bleed} ${classes.hero}`}>
                <Box className={classes.heroCopy}>
                    <Anchor
                        component={Link}
                        href={back}
                        size="xs"
                        c="oak.3"
                        underline="never"
                        className={classes.back}
                    >
                        ← {facetLabelPlural(tag.kind)}
                    </Anchor>
                    <Box className={classes.heroLine}>
                        {/* Their own picture, with the name: the prints are the day's moments of
                            theirs, this is who they are (§6 "A tag's picture"). Without one, a
                            stand-in, which the inset's menu can keep. A keyword pictured by its
                            people has them in the panels already; Edit still chooses it one. */}
                        {tag.picture?.source === "carriers" ? null : tag.picture ? (
                            <TagPictureInset
                                tag={tag}
                                picture={tag.picture}
                                onChoose={
                                    facesToChoose || total > 0
                                        ? () => setChoosingPicture(true)
                                        : undefined
                                }
                                onDone={setDone}
                            />
                        ) : (
                            standIn && (
                                <TagPictureInset
                                    tag={tag}
                                    standIn={standIn}
                                    onChoose={() => setChoosingPicture(true)}
                                />
                            )
                        )}
                        <Box className={classes.heroText}>
                            {/* The way back says which kind this is; only a keyword's being the
                                library's needs saying (§6 "One keyword box"). */}
                            {isSharedKeyword(tag.kind, tag.private) && (
                                <Text className={classes.eyebrow}>
                                    Shared {facetLabel(tag.kind).toLowerCase()}
                                </Text>
                            )}
                            <Group gap="sm" wrap="nowrap" align="center">
                                <h1
                                    className={classes.title}
                                    data-unnamed={tag.unnamed || undefined}
                                >
                                    {tag.name}
                                </h1>
                                <TagHeart
                                    tagId={tag.id}
                                    kind={tag.kind}
                                    stored={data.favorite}
                                    shortcut
                                    name={tag.name}
                                    // A thumb's worth, and level with the name rather than lost
                                    // in it.
                                    size="xl"
                                    glyphSize={26}
                                />
                            </Group>
                            {(tag.aliases?.length ?? 0) > 0 && (
                                <Text size="sm" c="oak.3">
                                    also {tag.aliases?.join(", ")}
                                </Text>
                            )}
                        </Box>
                    </Box>
                </Box>
                <TagPrints tagId={tag.id} />
            </Box>

            <Box className={`${classes.bleed} ${classes.bar}`}>
                <Box className={classes.actions}>
                    {/* About the items. A tag only your clips carry has none, and its clips have
                        their own shelf below. */}
                    {total > 0 && (
                        <PlayMenu
                            setParams={setParams}
                            onFromTop={(review) =>
                                void playFromTop(parseView(setParams), review).catch(
                                    () => undefined
                                )
                            }
                            empty={total === 0}
                        />
                    )}
                    {tag.unnamed && hasScope("admin") && (
                        <Button color="brass" onClick={() => setNaming(true)}>
                            Name them
                        </Button>
                    )}
                    <KeyTip label="Picture, name, aliases and links" keys={["e"]}>
                        <Button
                            variant="default"
                            leftSection={<PencilGlyph size={16} />}
                            onClick={() => setEditing(true)}
                        >
                            Edit
                        </Button>
                    </KeyTip>
                    {/* Finding more of this tag is its own page: what it asks reads faces across
                        the library, and browsing must never wait on it (§6 "Tags", §5f "Starting
                        from the performer"). */}
                    {(organises || !tag.unnamed) && (
                        <Button
                            component={Link}
                            href={
                                organises
                                    ? `/tags/${tag.id}/organise`
                                    : untaggedMentionsHref(tag.id)
                            }
                            prefetch={false}
                            variant="default"
                            leftSection={<ListGlyph size={16} />}
                        >
                            {organises ? "Organise" : touch ? "Untagged" : "Find untagged"}
                        </Button>
                    )}
                    {searchable &&
                        (touch ? (
                            <Button
                                variant="default"
                                leftSection={<GlobeGlyph size={16} />}
                                aria-label={webSearchTitle(tag)}
                                onClick={() => setSearching(true)}
                            >
                                Web
                            </Button>
                        ) : (
                            <WebSearchButton
                                subject={tag}
                                opened={searching}
                                onChange={setSearching}
                            />
                        ))}
                </Box>
            </Box>

            {/* The counts, your ratings and the rest of its facts, each a way into the grid. */}
            <Box mt="md">
                <TagLedger profile={data} />
            </Box>
            {facesToChoose && <SamePersonLine tagId={tag.id} />}

            {/* What they are, and your notes to yourself about them (§6 "Keywords on performers
                and sources"): the names, and the box to add with once asked for. */}
            {isDescribedKind(tag.kind) && (
                <Stack gap="xs" mt="md" align="flex-start">
                    <Box w="100%">
                        <TagKeywordEditor
                            tagIds={[tag.id]}
                            keywords={data.keywords}
                            adding={addingKeywords}
                            autoFocus
                        />
                    </Box>
                    <Button
                        variant="subtle"
                        color="brass"
                        size={touch ? "md" : "xs"}
                        px="xs"
                        leftSection={addingKeywords ? undefined : <PlusGlyph size={14} />}
                        onClick={() => setAddingKeywords((open) => !open)}
                    >
                        {addingKeywords ? "Done" : "Add keywords"}
                    </Button>
                </Stack>
            )}

            {touch && searching && (
                <WebSearchSheet subject={tag} onClose={() => setSearching(false)} />
            )}

            {/* From the picture's own menu; the Edit panel opens its own, over itself. */}
            <TagPicturePicker
                opened={choosingPicture}
                onClose={() => setChoosingPicture(false)}
                tag={tag}
                faces={facesToChoose}
                standIn={standIn}
                photos={data.imageCount > 0}
                videos={data.videoCount > 0}
            />

            {tag.unnamed && (
                <NameThemDialog
                    tag={{ ...tag, mediaCount: total }}
                    opened={naming}
                    onClose={() => setNaming(false)}
                    onDone={setDone}
                    onMerged={(id) => router.replace(`/tags/${encodeURIComponent(id)}`)}
                />
            )}

            <TagEditPanel
                opened={editing}
                onClose={() => setEditing(false)}
                tag={{ ...tag, mediaCount: total, describes }}
                scope={scope}
                curator={tag.private || hasScope("admin")}
                standIn={standIn}
                faces={facesToChoose}
                photos={data.imageCount > 0}
                videos={data.videoCount > 0}
                onDone={setDone}
                // An edit refreshes this page through the vocabulary cascade; a delete or merge
                // leaves no tag here, so it goes back to the list, or to the tag this one joined.
                onGone={(into) =>
                    into ? router.replace(`/tags/${encodeURIComponent(into)}`) : router.push(back)
                }
            />

            {done && (
                <Alert
                    variant="light"
                    color="brass"
                    mt="md"
                    onClose={() => setDone(null)}
                    withCloseButton
                >
                    {done}
                </Alert>
            )}

            <Stack gap={40} mt={32}>
                <TagShelves tagId={tag.id} seed={seed} kind={kind} shelves={shelves} />

                {/* Your own clips, after the items and in a lane of their own (§14e). */}
                {data.clipCount > 0 && <TagClipsShelf tagId={tag.id} />}

                {/* Who a keyword is on, apart from the items it is on (§6). */}
                {data.describes.map((described) => (
                    <DescribedTagsSection
                        key={described.kind}
                        keywordId={tag.id}
                        described={described}
                        seed={seed}
                    />
                ))}

                {/* Last, and asked for only once it is nearly in view: the tag's own items
                    are what the page is for, and the page no longer waits on this (§20). */}
                {total > 0 && (
                    <CompanionsSection
                        tagId={tag.id}
                        kind={tag.kind}
                        seed={seed}
                        shelved={shelved}
                    />
                )}

                {total === 0 && data.clipCount === 0 && data.describes.length === 0 && (
                    <Text size="sm" c="dimmed">
                        Nothing you can see carries this tag right now.
                    </Text>
                )}
            </Stack>
        </Box>
    );
};
