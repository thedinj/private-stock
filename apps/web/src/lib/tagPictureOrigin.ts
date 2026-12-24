import type { ShownTagPicture } from "@private-stock/core";

import { facetLabelPlural } from "@/lib/facetLabels";

/** Where the picture a tag shows came from, for the menus that change it. Null: a stand-in. */
export const tagPictureOrigin = (kind: string, picture: ShownTagPicture | null): string => {
    if (!picture) return "A stand-in from their items";
    if (picture.source === "user") return "Chosen picture";
    if (picture.source === "carriers") {
        return `From the ${facetLabelPlural(picture.of).toLowerCase()} it is on`;
    }

    return kind === "performer" ? "From their faces" : "Picked from their items";
};
