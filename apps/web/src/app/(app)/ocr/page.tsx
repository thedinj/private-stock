import { redirect } from "next/navigation";

import { queryOf, type SearchParams } from "@/lib/legacyRedirect";

/**
 * OCR's review moved to the Review area (now Review › Names) and its settings and bench to Processing,
 * where only the stage switch is left (§5d "How OCR reads is fixed").
 * The old tab says which. See `lib/legacyRedirect.ts`.
 */
const OldOcrPage = async ({ searchParams }: { searchParams: SearchParams }): Promise<never> => {
    const params = await searchParams;

    if (params.tab === "settings" || params.tab === "bench") {
        redirect("/admin/processing?tab=stages");
    }

    redirect(`/review/names${queryOf(params)}`);
};

export default OldOcrPage;
