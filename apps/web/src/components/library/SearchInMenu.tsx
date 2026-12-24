"use client";

import { ChoiceMenu } from "@/components/ChoiceMenu";
import { useKeywordsInUse } from "@/lib/api/tagKeywords";
import { carrierWords } from "@/lib/facetLabels";
import type { LibraryView } from "@/lib/libraryQuery";
import { searchReachesKeywords } from "@/lib/searchScope";

/**
 * Where the search looks (§5c "Found through a performer"): anywhere, on the item itself, or on
 * its performer or source. Anywhere is the answer nearly always, so this is offered only when the
 * words could be found on a performer or a source, or once one of the two has been chosen.
 */
export const SearchInMenu: React.FC<{
    view: LibraryView;
    onChange: (next: LibraryView) => void;
}> = ({ view, onChange }) => {
    const performers = useKeywordsInUse("performer");
    const sources = useKeywordsInUse("source");
    const keywords = [...(performers.data?.keywords ?? []), ...(sources.data?.keywords ?? [])];

    if (
        view.search === "" ||
        (view.searchIn === null && !searchReachesKeywords(view.search, keywords))
    ) {
        return null;
    }

    return (
        <ChoiceMenu
            label="Where the search looks"
            value={view.searchIn ?? "anywhere"}
            options={[
                { value: "anywhere", label: "Anywhere" },
                { value: "items", label: "On the item itself" },
                {
                    value: "keywords",
                    label: `On its ${carrierWords()}`,
                },
            ]}
            onChange={(value) =>
                onChange({ ...view, searchIn: value === "anywhere" ? null : value, page: 0 })
            }
        />
    );
};
