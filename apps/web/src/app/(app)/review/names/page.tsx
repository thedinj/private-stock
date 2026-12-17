"use client";

import { Suspense } from "react";
import Link from "next/link";
import { Button, Stack, Tabs } from "@mantine/core";

import { nameProposalLists, reviewMedia } from "@private-stock/core";

import { NameAutoTagCard } from "@/components/names/NameAutoTagCard";
import { NamesTaggedLog } from "@/components/names/NamesTaggedLog";
import { NewNames } from "@/components/names/NewNames";
import { OcrQueueSheet } from "@/components/ocr/OcrQueueSheet";
import { OcrRuleSheet } from "@/components/ocr/OcrRuleSheet";
import { ReadRightAfterAll } from "@/components/ocr/ReadRightAfterAll";
import { ReviewKindFilter } from "@/components/review/ReviewKindFilter";
import { PagePlate } from "@/components/shell/PagePlate";
import { roomRuns } from "@/lib/activeDomain";
import { useOcrCounts } from "@/lib/api/ocr";
import { defineView, enumField, textField, useUrlSearch, useUrlView } from "@/lib/urlView";

/**
 * Names (§5d): tagging performers and sources from a name in an item's own words -- read on screen
 * by OCR, or in its file name, title and details.
 *
 * - **To tag** is OCR's queue: items with a name read on screen nobody has decided about, newest
 *   first, under any correction a new name says was a mistake ("Read right after all?"). Tagging one makes the pair a rule, so the queue only ever holds what is new. It opens
 *   on videos; photos are behind its kind control, since they are the exception in this
 *   collection.
 * - **By name** is the switch for names in file names, titles and details tagging by themselves
 *   (§5d "Tagging from a name, by itself"), and whose names would tag how many items.
 * - **Tagged for you** is everything either tagged by itself, in one list, for checking it.
 * - **New names** proposes performers and sources from handles read on screen that nobody answers
 *   to yet (§5d "New names"), in five lists -- Waiting, Already tagged, Later, Skipped, Added -- every one of
 *   which can be left again.
 * - **Rules** is every OCR decision by its text, for withdrawing one.
 *
 * In a room that does not read screens (§21) only By name and Tagged for you are here: file names
 * are everywhere. Correcting or dismissing read text is done from an item's details, where it is
 * read; how OCR reads is on Processing › OCR, linked from the header.
 *
 * Everything is in the address except the scroll position, so opening an item and coming back
 * returns to the same list.
 */
const namesView = defineView("/review/names", {
    tab: enumField("tab", ["queue", "newNames", "byName", "auto", "rules"], "queue"),
    list: enumField("list", nameProposalLists, "waiting"),
    match: enumField("match", ["accepted", "rejected"], "accepted"),
    q: textField("q"),
    media: enumField("media", reviewMedia, "video"),
});

const NamesReview: React.FC = () => {
    const [view, apply] = useUrlView(namesView);
    const readsScreens = roomRuns("ocr");
    const counts = useOcrCounts(readsScreens);
    const [searchText, setSearchText] = useUrlSearch(view.q, (q) => apply({ q }));

    // OCR's own tabs are not here where screens are not read.
    const tab =
        !readsScreens && (view.tab === "queue" || view.tab === "rules" || view.tab === "newNames")
            ? "byName"
            : view.tab;
    const byMedia = readsScreens ? counts.data?.waiting : undefined;
    const waiting =
        byMedia && (view.media === "all" ? byMedia.video + byMedia.image : byMedia[view.media]);

    return (
        <Stack gap="lg">
            <PagePlate
                eyebrow={
                    waiting === undefined
                        ? "Review"
                        : waiting === 0
                          ? "Nothing to tag"
                          : `${waiting.toLocaleString()} ${waiting === 1 ? "item" : "items"} to tag`
                }
                title="Names"
                actions={
                    readsScreens && (
                        <Button
                            component={Link}
                            prefetch={false}
                            href="/admin/processing?tab=ocr"
                            variant="default"
                        >
                            OCR settings
                        </Button>
                    )
                }
            />

            <Tabs
                value={tab}
                onChange={(value) =>
                    value &&
                    apply({
                        tab: namesView.parse(new URLSearchParams({ tab: value })).tab,
                        q: "",
                    })
                }
                color="brass"
                // Each sheet binds its keys to the window, so only the one on screen may exist.
                keepMounted={false}
            >
                <Tabs.List mb="lg">
                    {readsScreens && (
                        <Tabs.Tab value="queue">
                            To tag
                            {waiting ? ` · ${waiting.toLocaleString()}` : ""}
                        </Tabs.Tab>
                    )}
                    {readsScreens && <Tabs.Tab value="newNames">New names</Tabs.Tab>}
                    <Tabs.Tab value="byName">By name</Tabs.Tab>
                    <Tabs.Tab value="auto">Tagged for you</Tabs.Tab>
                    {readsScreens && <Tabs.Tab value="rules">Rules</Tabs.Tab>}
                </Tabs.List>

                {readsScreens && (
                    <Tabs.Panel value="queue">
                        <Stack gap="md">
                            <ReadRightAfterAll />
                            <ReviewKindFilter
                                value={view.media}
                                onChange={(media) => apply({ media })}
                                counts={byMedia}
                            />
                            <OcrQueueSheet media={view.media} />
                        </Stack>
                    </Tabs.Panel>
                )}

                {readsScreens && (
                    <Tabs.Panel value="newNames">
                        <NewNames list={view.list} onList={(list) => apply({ list })} />
                    </Tabs.Panel>
                )}

                <Tabs.Panel value="byName">
                    <NameAutoTagCard />
                </Tabs.Panel>

                <Tabs.Panel value="auto">
                    <NamesTaggedLog readsScreens={readsScreens} />
                </Tabs.Panel>

                {readsScreens && (
                    <Tabs.Panel value="rules">
                        <OcrRuleSheet
                            filters={{ status: view.match, search: view.q }}
                            onFilters={(next) => apply(next.status ? { match: next.status } : {})}
                            searchText={searchText}
                            onSearchText={setSearchText}
                        />
                    </Tabs.Panel>
                )}
            </Tabs>
        </Stack>
    );
};

/** `useUrlView` reads the search parameters, which Next requires to sit under a boundary. */
const NamesPage: React.FC = () => (
    <Suspense>
        <NamesReview />
    </Suspense>
);

export default NamesPage;
