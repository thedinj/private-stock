import {
    useInfiniteQuery,
    useMutation,
    useQueryClient,
    type QueryClient,
} from "@tanstack/react-query";

import type {
    NameProposalAddInput,
    NameProposalDecideInput,
    NameProposalKeyInput,
    NameProposalList,
    NameProposalPage,
    NameProposalResult,
} from "@private-stock/core";

import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { invalidateVocabulary } from "@/lib/api/tags";

/** One list of New names (§5d "New names"), a page at a time. */
export const useNameProposals = (list: NameProposalList) =>
    useInfiniteQuery({
        queryKey: queryKeys.ocr.newNamesOf(list),
        queryFn: ({ pageParam }) =>
            api<NameProposalPage>(`/api/names/proposals?list=${list}&offset=${pageParam}`),
        initialPageParam: 0,
        getNextPageParam: (last) => last.next,
    });

/**
 * After any decision: every list, since a name moves between them, and the counts on the tabs.
 * Adding and undoing also change tags, OCR pairs and the vocabulary. See docs/CACHE_KEYS.md.
 */
const refresh = (queryClient: QueryClient, tags: boolean): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.newNames() });

    if (tags) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.all() });
        invalidateVocabulary(queryClient);
    }
};

const useProposalMutation = <Input, Result>(path: string, tags: boolean) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: Input) =>
            api<Result>(`/api/names/proposals/${path}`, {
                method: "POST",
                body: JSON.stringify(input),
            }),
        onSuccess: () => refresh(queryClient, tags),
    });
};

export const useAddNameProposal = () =>
    useProposalMutation<NameProposalAddInput, NameProposalResult>("add", true);
export const useDecideNameProposal = () =>
    useProposalMutation<NameProposalDecideInput, { ok: true }>("decide", false);
export const useBringBackNameProposal = () =>
    useProposalMutation<NameProposalKeyInput, { ok: true }>("bring-back", false);
export const useUndoNameProposal = () =>
    useProposalMutation<NameProposalKeyInput, { ok: true }>("undo", true);
