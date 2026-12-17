"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Anchor, Box, Button, Center, Group, Loader, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import { SHARP_OR_SMOOTH, tagProfileKind, type MediaListItem } from "@private-stock/core";

import { FavoriteToggle } from "@/components/FavoriteToggle";
import { KeyTip } from "@/components/KeyTip";
import { LoadFailed } from "@/components/LoadFailed";
import { PlayMenu } from "@/components/PlayMenu";
import { SectionHead, ShelfTiles } from "@/components/library/LibraryRoom";
import { GlobeGlyph, ListGlyph, PencilGlyph } from "@/components/media/Glyph";
import { roomRuns } from "@/lib/activeDomain";
import { useAuth } from "@/lib/api/AuthProvider";
import { useTagFavorite, useTagProfile } from "@/lib/api/tags";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { parseView, untaggedMentionsHref } from "@/lib/libraryQuery";
import { usePlayFromTop } from "@/lib/playFromTop";
import { useRememberedHref } from "@/lib/rememberedPages";
import { isTypingTarget } from "@/lib/typingTarget";
import { useTagSeed } from "@/lib/useTagSeed";

import { CompanionsSection } from "./CompanionsSection";
import { TagClipsShelf } from "./TagClipsShelf";
import { KindCounts } from "./KindCounts";
import { TagEditPanel } from "./TagEditPanel";
import { TagPictureInset } from "./TagPictureInset";
import { TagPicturePicker } from "./TagPicturePicker";
import { TagRatingLine } from "./TagRatingLine";
import { useWebSearchAvailable, WebSearchButton, WebSearchSheet } from "./WebSearch";
import classes from "./TagProfile.module.scss";

/**
 * One tag's own page: a person, a source, a keyword (§6 "Tags").
 *
 * What the browse row's name leads to, and the answer to "show me Dad". A picture window like
 * the room's, the counts as ways straight into the grid, the set put on screen as a tasting or
 * a showcase, and short shelves -- three of what it shows, and a tag's photos when it shows its
 * videos. The whole set is always one click away -- this page is a way in, not a second grid.
 *
 * For a performer, the people they appear with, because that is the next question -- below the
 * shelves, and fetched on its own once it nears the viewport (`CompanionsSection`).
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
    const heart = useTagFavorite(tagId, data?.favorite ?? false);
    const [editing, setEditing] = useState(false);
    const [choosingPicture, setChoosingPicture] = useState(false);
    const [searching, setSearching] = useState(false);
    const hasEngines = useWebSearchAvailable(data?.tag.kind);
    /** An administrator keeps the way in when there are no engines: it leads to adding one. */
    const searchable = data !== undefined && (hasEngines || hasScope("admin"));
    const [done, setDone] = useState<string | null>(null);
    const playFromTop = usePlayFromTop();
    /** The scss's phone: the actions are equal buttons, each its glyph over its name. */
    const touch = useMediaQuery("(max-width: 48em)") ?? false;
    const { toggle } = heart;
    const loaded = data !== undefined;

    /**
     * h for heart, as on an item's page, e to edit and w for the web. An effect because a key
     * binding is a subscription to the window, not a fetch; it steps aside for typing -- the edit
     * panel is mostly text boxes -- and for a held key, which would otherwise flicker the mark.
     */
    useEffect(() => {
        if (!loaded) {
            return;
        }

        const listener = (event: KeyboardEvent) => {
            if (
                !["h", "e", "w"].includes(event.key) ||
                event.repeat ||
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                isTypingTarget(event.target)
            ) {
                return;
            }

            if (event.key !== "h") {
                // Not over a dialogue, which either would open on top of.
                if (document.querySelector('[aria-modal="true"]')) return;
                if (event.key === "w" && !searchable) return;

                event.preventDefault();
                if (event.key === "w") {
                    setSearching(true);
                } else {
                    setEditing(true);
                }
                return;
            }

            event.preventDefault();
            toggle();
        };

        window.addEventListener("keydown", listener);

        return () => window.removeEventListener("keydown", listener);
    }, [loaded, toggle, searchable]);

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
    const manageHref = useRememberedHref("/tags/manage");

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

    const { tag, hero, shelves } = data;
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
    const allHref = `/?${setParams.toString()}`;
    const photosParams = new URLSearchParams({ view: "grid", tags: tag.id, kind: "image" });
    const sharpParams = new URLSearchParams(setParams);
    sharpParams.set("groups", JSON.stringify([SHARP_OR_SMOOTH]));
    sharpParams.set("sort", "resolution");
    const back = browseHref[tag.kind] ?? manageHref;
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
    /** With no picture of its own, the window's item stands in, as it did on the browse tile. */
    const standIn = !tag.picture && hero?.coverUrl ? { ...hero, coverUrl: hero.coverUrl } : null;

    /** Your ratings of their videos: under the name on a phone, otherwise in the bar. */
    const ratings = data.videoCount > 0 && data.ratings.mine.rated > 0 && (
        <TagRatingLine
            counts={data.ratings.mine.counts}
            rated={data.ratings.mine.rated}
            average={data.ratings.mine.average}
            room={data.ratings.room}
            videoCount={data.videoCount}
            href={(n) =>
                `/?${new URLSearchParams({
                    view: "grid",
                    kind: "video",
                    tags: tag.id,
                    minRating: String(n),
                    maxRating: String(n),
                }).toString()}`
            }
        />
    );

    const shelf = (title: string, items: MediaListItem[], href: string) =>
        items.length > 0 && (
            <Box>
                <SectionHead title={title} href={href} />
                <ShelfTiles items={items} />
            </Box>
        );

    return (
        <Box>
            <Box className={`${classes.bleed} ${classes.hero}`}>
                {hero?.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={hero.coverUrl} alt="" className={classes.heroImage} />
                ) : (
                    <Box className={classes.heroFallback} />
                )}
                <Box className={classes.scrimSide} />
                <Box className={classes.scrimFoot} />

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
                        {/* Their own picture, beside the name: the window is the day's sample of
                            their items, this is who they are (§6 "A tag's picture"). Without
                            one, a stand-in, which the inset's menu can keep. */}
                        {tag.picture ? (
                            <TagPictureInset
                                tag={tag}
                                picture={tag.picture}
                                onChoose={() => setChoosingPicture(true)}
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
                            {/* The way back says which kind this is; only its being yours needs
                                saying. */}
                            {tag.private && (
                                <Text className={classes.eyebrow}>
                                    Your {facetLabel(tag.kind).toLowerCase()}
                                </Text>
                            )}
                            <Group gap="sm" wrap="nowrap" align="center">
                                <h1 className={classes.title}>{tag.name}</h1>
                                <FavoriteToggle
                                    favorite={heart.favorite}
                                    onToggle={toggle}
                                    burstKey={heart.burstKey}
                                    shortcut
                                    subject={tag.name}
                                    // A thumb's worth, and level with the name rather than lost
                                    // in it.
                                    size="xl"
                                />
                            </Group>
                            <Group gap="xs" style={{ rowGap: 0 }}>
                                <KindCounts
                                    tagId={tag.id}
                                    videoCount={data.videoCount}
                                    imageCount={data.imageCount}
                                    clipCount={data.clipCount}
                                    size="lg"
                                />
                                {(tag.aliases?.length ?? 0) > 0 && (
                                    <Text size="sm" c="oak.3">
                                        also {tag.aliases?.join(", ")}
                                    </Text>
                                )}
                            </Group>
                            {touch && ratings}
                        </Box>
                    </Box>
                </Box>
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
                    <KeyTip label="Picture, name and aliases" keys={["e"]}>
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
                    <Button
                        component={Link}
                        href={organises ? `/tags/${tag.id}/organise` : untaggedMentionsHref(tag.id)}
                        prefetch={false}
                        variant="default"
                        leftSection={<ListGlyph size={16} />}
                    >
                        {organises ? "Organise" : touch ? "Untagged" : "Find untagged"}
                    </Button>
                    {searchable &&
                        (touch ? (
                            <Button
                                variant="default"
                                leftSection={<GlobeGlyph size={16} />}
                                aria-label="Search the web"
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
                {!touch && ratings}
            </Box>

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

            <TagEditPanel
                opened={editing}
                onClose={() => setEditing(false)}
                tag={{ ...tag, mediaCount: total }}
                scope={scope}
                curator={tag.private || hasScope("admin")}
                standIn={standIn}
                faces={facesToChoose}
                photos={data.imageCount > 0}
                videos={data.videoCount > 0}
                onDone={setDone}
                // An edit refreshes this page through the vocabulary cascade; a delete or merge
                // leaves no tag here, so it goes back to the list.
                onGone={() => router.push(back)}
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

            <Stack gap={40} mt={40}>
                {shelf("Recently added", shelves.recent, allHref)}
                {shelf("Top rated", shelves.topRated, `${allHref}&sort=rating`)}
                {shelf("Shuffled", shelves.shuffled, `${allHref}&sort=random&seed=${seed}`)}
                {/* Above 1080p or above 30 fps, sharpest first; its videos only. */}
                {shelf("Sharp & smooth", shelves.sharpOrSmooth, `/?${sharpParams.toString()}`)}
                {/* The photos of a tag with videos, which the shelves above keep to (§14e). */}
                {shelf(
                    "Photos",
                    shelves.photos,
                    `/?${photosParams.toString()}&sort=random&seed=${seed}`
                )}

                {/* Your own clips, after the items and in a lane of their own (§14e). */}
                {data.clipCount > 0 && <TagClipsShelf tagId={tag.id} />}

                {/* Last, and asked for only once it is nearly in view: the tag's own items
                    are what the page is for, and the page no longer waits on this (§20).
                    Library performers only -- nothing else has companions. */}
                {tag.kind === "performer" && !tag.private && total > 0 && (
                    <CompanionsSection tagId={tag.id} seed={seed} />
                )}

                {total === 0 && data.clipCount === 0 && (
                    <Text size="sm" c="dimmed">
                        Nothing you can see carries this tag right now.
                    </Text>
                )}
            </Stack>
        </Box>
    );
};
