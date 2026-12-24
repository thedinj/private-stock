import { describedKinds, type TagBrowseRow } from "@private-stock/core";

import { facetLabelPlural } from "@/lib/facetLabels";

import { itemsText } from "./KeywordFact";
import { tagDay } from "./TagSortFact";

/**
 * The cheap facts every view states about a tag (§6 "Tags: five views"): what the browse pass
 * already counted, in the same words on a hang's ledger, a row and the table, so a figure never
 * reads one way in one view and another in the next.
 */

export interface TagFigure {
    label: string;
    value: string;
}

export const averageText = (average: number | null): string =>
    average === null ? "—" : `${average.toFixed(1)}★`;

export const tagFigures = (row: TagBrowseRow): TagFigure[] => [
    { label: "Videos", value: row.videoCount.toLocaleString() },
    { label: "Photos", value: row.imageCount.toLocaleString() },
    { label: "Clips", value: row.clipCount.toLocaleString() },
    { label: "Average", value: averageText(row.averageRating) },
    { label: "Tagged", value: row.lastTaggedAt ? tagDay(row.lastTaggedAt) : "—" },
    // Who has a keyword, on them or on their items.
    ...(row.reach
        ? describedKinds.map((kind) => ({
              label: facetLabelPlural(kind),
              value: (row.reach?.[kind] ?? 0).toLocaleString(),
          }))
        : []),
    // The one keyword the list is filtered by (§6 "Keywords, on them and on their videos").
    ...(row.picked
        ? [
              {
                  label: "Keyword",
                  value: [
                      ...(row.picked.onThem ? ["on them"] : []),
                      ...(row.picked.items > 0 ? [itemsText(row, row.picked.items)] : []),
                  ].join(" · "),
              },
          ]
        : []),
];
