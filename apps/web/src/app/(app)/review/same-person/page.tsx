"use client";

import { Suspense } from "react";
import { Button, Stack } from "@mantine/core";

import { samePersonLists } from "@private-stock/core";

import { SamePersonList } from "@/components/samePerson/SamePersonList";
import { PagePlate } from "@/components/shell/PagePlate";
import { useSamePerson } from "@/lib/api/samePerson";
import { defineView, enumField, textField, useUrlView } from "@/lib/urlView";

/**
 * Same person? (§5f "One person, two tags"): performers who may be one person under two names,
 * found by their faces, their items and their names after each references run. A couple of dozen
 * rows at most, so one plain list per decision, in the address so an opened performer's Back
 * returns to it. From a performer's page it holds their pairs alone, until asked for all.
 */
const samePersonView = defineView("/review/same-person", {
    list: enumField("list", samePersonLists, "waiting"),
    performer: textField("performer"),
});

const SamePersonReview: React.FC = () => {
    const [view, apply] = useUrlView(samePersonView);
    const tagId = view.performer || undefined;
    const waiting = useSamePerson("waiting", tagId).data?.counts.waiting;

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
            {tagId && (
                <Button
                    variant="subtle"
                    color="brass"
                    mih={44}
                    style={{ alignSelf: "flex-start" }}
                    onClick={() => apply({ performer: "" })}
                >
                    One performer’s pairs. Show everybody’s
                </Button>
            )}
            <SamePersonList list={view.list} onList={(list) => apply({ list })} tagId={tagId} />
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
