import type { ItemPeople } from "@private-stock/core";

/**
 * One person found in an item, and how a decision about them names their faces (§5f "Decisions
 * you can take back").
 *
 * Shared by the item page's People panel and the tasting's suggestion, so both send the faces a
 * decision is about the same way: every face of the person, and the one shown, which is the face
 * a decision says was seen.
 */

export type ItemPerson = ItemPeople["people"][number];

export const facesOf = (person: ItemPerson) => ({
    faceIds: person.card.faceIds,
    shownFaceId: person.card.face.id,
});

/**
 * The one performer worth asking about while tasting (§14g "Judging while tasting"): the first
 * person who looks clearly like a performer the item does not carry. In the order the item's
 * panel lists them, so the tasting asks the question the panel would ask first.
 */
export const tastingSuggestion = <P extends Pick<ItemPerson, "state" | "tagged" | "performer">>(
    people: readonly P[] | undefined,
    dismissed: ReadonlySet<string>
): (P & { performer: NonNullable<P["performer"]> }) | null => {
    for (const person of people ?? []) {
        const { performer } = person;

        if (
            person.state === "suggested" &&
            !person.tagged &&
            performer &&
            !dismissed.has(performer.id)
        ) {
            return { ...person, performer };
        }
    }

    return null;
};
