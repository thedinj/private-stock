"use client";

import { Suspense } from "react";
import { Stack } from "@mantine/core";

import { samePersonLists } from "@private-stock/core";

import { SamePersonList } from "@/components/samePerson/SamePersonList";
import { PagePlate } from "@/components/shell/PagePlate";
import { useSamePerson } from "@/lib/api/samePerson";
import { defineView, enumField, useUrlView } from "@/lib/urlView";

/**
 * Same person? (§5f "One person, two tags"): performers who may be one person under two names,
 * found by their faces and their items after each references run. A dozen rows at most, so one
 * plain list per decision, in the address so an opened performer's Back returns to it.
 */
const samePersonView = defineView("/review/same-person", {
    list: enumField("list", samePersonLists, "waiting"),
});

const SamePersonReview: React.FC = () => {
    const [view, apply] = useUrlView(samePersonView);
    const waiting = useSamePerson("waiting").data?.counts.waiting;

    return (
        <Stack gap="lg">
            <PagePlate
                eyebrow={
                    waiting === undefined
                        ? "Review"
                        : waiting === 0
                          ? "Nothing to decide"
                          : `${waiting} ${waiting === 1 ? "pair" : "pairs"} to decide`
                }
                title="Same person?"
            />
            <SamePersonList list={view.list} onList={(list) => apply({ list })} />
        </Stack>
    );
};

/** `useUrlView` reads the search parameters, which Next requires to sit under a boundary. */
const SamePersonPage: React.FC = () => (
    <Suspense>
        <SamePersonReview />
    </Suspense>
);

export default SamePersonPage;
