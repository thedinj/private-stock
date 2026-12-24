"use client";

import Link from "next/link";
import { Anchor, Box, Text } from "@mantine/core";

import type { DescribedTags } from "@private-stock/core";

import { SectionHead } from "@/components/library/LibraryRoom";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { DEFAULT_VIEW, viewToParams } from "@/lib/libraryQuery";
import { describedGroups } from "@/lib/keywordPicks";
import { keywordListHref } from "@/lib/tagBrowseView";

import classes from "./CompanionsSection.module.scss";
import { TagKindGlyph } from "./TagKindGlyph";
import { TagPeek } from "./TagPeek";

/**
 * The performers, or the sources, a keyword is on (§6 "Keywords on performers and sources"), on
 * the keyword's own page. Apart from its items and counted apart: twelve performers are not
 * twelve videos. Their items are one link away, as the library's own filter.
 */
export const DescribedTagsSection: React.FC<{
    keywordId: string;
    described: DescribedTags;
    seed: number;
}> = ({ keywordId, described, seed }) => {
    const { kind, total, tags } = described;
    const many = facetLabelPlural(kind);
    const itemsHref = `/?${viewToParams({
        ...DEFAULT_VIEW,
        mode: "grid",
        groups: describedGroups(kind, { with: [keywordId], without: [], match: "all" }),
    })}`;

    return (
        <Box>
            <SectionHead
                title={`On ${total === 1 ? "this" : "these"} ${(total === 1 ? facetLabel(kind) : many).toLowerCase()}`}
                note={total > tags.length ? `${total.toLocaleString()} in all` : undefined}
                href={keywordListHref(kind, keywordId, "them")}
            />
            <Box className={classes.portraits}>
                {tags.map((tag) => (
                    <TagPeek key={tag.tagId} tagId={tag.tagId}>
                        <Link href={`/tags/${tag.tagId}?seed=${seed}`} className={classes.portrait}>
                            <Box className={classes.face}>
                                {tag.picture ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={tag.picture.smallUrl}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                    />
                                ) : (
                                    <TagKindGlyph kind={kind} />
                                )}
                            </Box>
                            <Text className={classes.portraitName} lineClamp={2}>
                                {tag.name}
                            </Text>
                        </Link>
                    </TagPeek>
                ))}
            </Box>
            <Anchor component={Link} href={itemsHref} size="sm" c="brass.4" mt="sm" display="block">
                Videos with {total === 1 ? "this" : "any of these"}{" "}
                {(total === 1 ? facetLabel(kind) : many).toLowerCase()} →
            </Anchor>
        </Box>
    );
};
