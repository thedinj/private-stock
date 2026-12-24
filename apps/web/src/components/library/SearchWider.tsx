"use client";

import Link from "next/link";
import { Button } from "@mantine/core";

import { widerSearchHref } from "@/lib/headerSearch";
import type { LibraryView } from "@/lib/libraryQuery";

interface SearchWiderProps {
    view: LibraryView;
}

/**
 * On an empty grid: the same words without the other filters (§14 "The header search"). Not there
 * when the words are all that was asked, since there is nothing to drop.
 */
export const SearchWider: React.FC<SearchWiderProps> = ({ view }) => {
    const href = widerSearchHref(view, view.search);

    if (href === null) return null;

    return (
        <Button component={Link} href={href} variant="light" mih={44}>
            Search without these filters
        </Button>
    );
};
