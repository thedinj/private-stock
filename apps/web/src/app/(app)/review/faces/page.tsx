"use client";

import { Suspense, useRef } from "react";
import { Stack, Tabs } from "@mantine/core";

import { reviewMedia, suggestionViewSchema } from "@private-stock/core";

import { AutoTagSheet } from "@/components/faces/AutoTagSheet";
import { FaceHistorySheet } from "@/components/faces/FaceHistorySheet";
import { NewPeopleSheet } from "@/components/faces/NewPeopleSheet";
import { SuggestionsSheet } from "@/components/faces/SuggestionsSheet";
import { PagePlate } from "@/components/shell/PagePlate";
import { defineView, enumField, textField, useUrlView } from "@/lib/urlView";

/**
 * Faces (§5f): who the people in items are, across the library. A performer's own Faces tab is
 * where what is decided about them is seen and corrected; this is for the rest.
 *
 * - **Suggestions**: people in items who look clearly like a performer, a performer at a time,
 *   one card for each person in each item, and those set aside as unsure (§5f "Suggestions").
 * - **New people**: people who match nobody known, seen on three or more items, a list to open one
 *   at a time, and those set aside (§5f "New people").
 * - **Would tag**: what faces would tag by themselves, checked before they are allowed to, and
 *   the switch that allows them.
 * - **History**: every face decision, yours and the app's, each undoable (§5f "Decisions you can
 *   take back").
 *
 * Suggestions opens on videos; photos are behind its kind control, since they are the exception
 * in this collection. Would tag has none: it is a fair sample of what the rule would do, and
 * narrowing it would no longer be one.
 */
const facesView = defineView("/review/faces", {
    tab: enumField("tab", ["suggestions", "newPeople", "wouldTag", "history"], "suggestions"),
    // A performer's page links here narrowed to them.
    performer: textField("performer"),
    // New people: the list or Set aside, and the person open, so Back and an item's Back find it.
    people: enumField("people", ["toName", "setAside"], "toName"),
    person: textField("person"),
    media: enumField("media", reviewMedia, "video"),
    // Suggestions: those to review, or those set aside as unsure.
    show: enumField("show", suggestionViewSchema.options, "toReview"),
});

const FacesReview: React.FC = () => {
    const [view, apply] = useUrlView(facesView);
    // Whether this visit went into a performer from the list, so "Everyone" can be Back.
    const drilledIn = useRef(false);
    // The same, for a person opened in New people.
    const openedPerson = useRef(false);

    return (
        <Stack gap="lg">
            <PagePlate eyebrow="Review" title="Faces" />

            <Tabs
                value={view.tab}
                onChange={(value) =>
                    value &&
                    apply({
                        tab: facesView.parse(new URLSearchParams({ tab: value })).tab,
                        performer: "",
                        person: "",
                    })
                }
                color="brass"
                keepMounted={false}
            >
                <Tabs.List mb="lg">
                    <Tabs.Tab value="suggestions">Suggestions</Tabs.Tab>
                    <Tabs.Tab value="newPeople">New people</Tabs.Tab>
                    <Tabs.Tab value="wouldTag">Would tag</Tabs.Tab>
                    <Tabs.Tab value="history">History</Tabs.Tab>
                </Tabs.List>

                <Tabs.Panel value="suggestions">
                    <SuggestionsSheet
                        performer={view.performer || null}
                        onPerformer={(performer) => {
                            if (performer && view.performer) {
                                // One performer to the next: everyone is still one Back away.
                                apply({ performer });
                            } else if (performer) {
                                // A step into one performer: Back returns to everyone.
                                drilledIn.current = true;
                                apply({ performer }, { push: true });
                            } else if (drilledIn.current) {
                                // Undo the step rather than stacking another entry on it.
                                drilledIn.current = false;
                                window.history.back();
                            } else {
                                // Arrived narrowed to them, from their page: nothing to go back to.
                                apply({ performer: "" });
                            }
                        }}
                        media={view.media}
                        onMedia={(media) => apply({ media })}
                        view={view.show}
                        onView={(show) => apply({ show })}
                    />
                </Tabs.Panel>

                <Tabs.Panel value="newPeople">
                    <NewPeopleSheet
                        view={view.people}
                        onView={(people) => apply({ people, person: "" })}
                        person={view.person || null}
                        onPerson={(person) => {
                            if (person && view.person) {
                                // One person to the next: the list is still one Back away.
                                apply({ person });
                            } else if (person) {
                                openedPerson.current = true;
                                apply({ person }, { push: true });
                            } else if (openedPerson.current) {
                                openedPerson.current = false;
                                window.history.back();
                            } else {
                                apply({ person: "" });
                            }
                        }}
                    />
                </Tabs.Panel>

                <Tabs.Panel value="wouldTag">
                    <AutoTagSheet />
                </Tabs.Panel>

                <Tabs.Panel value="history">
                    <FaceHistorySheet />
                </Tabs.Panel>
            </Tabs>
        </Stack>
    );
};

/** `useUrlView` reads the search parameters, which Next requires to sit under a boundary. */
const FacesPage: React.FC = () => (
    <Suspense>
        <FacesReview />
    </Suspense>
);

export default FacesPage;
