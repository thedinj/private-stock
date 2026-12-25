"use client";

import { Suspense } from "react";

import { TagBrowsePage } from "@/components/tags/TagBrowsePage";
import { facetLabelPlural } from "@/lib/facetLabels";

/** Keywords, yours and the library's in one list, the library's marked (§6 "One keyword box"). */
const KeywordsPage: React.FC = () => (
    <Suspense>
        <TagBrowsePage
            kind="tag"
            eyebrow="Tags"
            title={facetLabelPlural("tag")}
            empty="No keywords yet. Add one on any item's page."
        />
    </Suspense>
);

export default KeywordsPage;
