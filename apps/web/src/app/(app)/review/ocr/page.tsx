import { redirect } from "next/navigation";

import { queryOf, type SearchParams } from "@/lib/legacyRedirect";

/**
 * OCR's review became Review › Names, beside tagging from file names (§5d, §12c): same tabs, same
 * address parameters. See `lib/legacyRedirect.ts`.
 */
const OldOcrReviewPage = async ({
    searchParams,
}: {
    searchParams: SearchParams;
}): Promise<never> => {
    redirect(`/review/names${queryOf(await searchParams)}`);
};

export default OldOcrReviewPage;
