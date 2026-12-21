"use client";

import { Suspense } from "react";

import { ClearingOutPage } from "@/components/clearOut/ClearingOutPage";
import { PageLoader } from "@/components/shell/PageLoader";

/** Clearing out (§10j): the piles your verdicts make. Admin, under Review. */
const Page: React.FC = () => (
    // The pile's address is read with useSearchParams, which needs a boundary.
    <Suspense fallback={<PageLoader />}>
        <ClearingOutPage />
    </Suspense>
);

export default Page;
