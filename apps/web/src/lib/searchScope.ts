import { normalizeName, type KeywordInUse, type SearchIn } from "@private-stock/core";

import { carrierWords } from "./facetLabels";

/**
 * Whether a search's words could be found on a performer or a source (§5c "Found through a
 * performer"), which is when choosing where to look is worth offering. The server's rule for a
 * tag's names (`tagNamePatterns`): the start of any word, or part of a long enough one.
 */
export const searchReachesKeywords = (
    search: string,
    keywords: readonly Pick<KeywordInUse, "name" | "aliases">[]
): boolean => {
    const names = keywords
        .flatMap((keyword) => [keyword.name, ...keyword.aliases])
        .map(normalizeName);

    return normalizeName(search)
        .split(" ")
        .some(
            (word) =>
                word !== "" &&
                names.some(
                    (name) =>
                        ` ${name}`.includes(` ${word}`) ||
                        (word.length >= 4 && name.replace(/ /g, "").includes(word))
                )
        );
};

/** Where a search looked, after its words, or nothing when that was everywhere. */
export const searchInWords = (searchIn: SearchIn | null): string =>
    searchIn === "items"
        ? " on the item itself"
        : searchIn === "keywords"
          ? ` on its ${carrierWords()}`
          : "";
