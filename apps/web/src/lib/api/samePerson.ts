import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
    SamePersonBringBackInput,
    SamePersonDecideInput,
    SamePersonList,
    SamePersonPage,
    SamePersonWaiting,
} from "@private-stock/core";

import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";

/** One list of One person, two tags (§5f): a dozen rows, so not paged. */
export const useSamePerson = (list: SamePersonList) =>
    useQuery({
        queryKey: queryKeys.tags.samePersonOf(list),
        queryFn: () => api<SamePersonPage>(`/api/same-person?list=${list}`),
    });

/** How many pairs wait, for the Review link. Administrators only. */
export const useSamePersonWaiting = (enabled: boolean) =>
    useQuery({
        queryKey: queryKeys.tags.samePersonWaiting(),
        queryFn: () => api<SamePersonWaiting>("/api/same-person/waiting"),
        enabled,
    });

/**
 * Later, Different people and Bring back move a pair between lists and change the count on the
 * Review link: every list and the count, one prefix. See docs/CACHE_KEYS.md.
 */
const usePairMutation = <Input>(path: string) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: Input) =>
            api<{ ok: true }>(`/api/same-person/${path}`, {
                method: "POST",
                body: JSON.stringify(input),
            }),
        onSuccess: () =>
            void queryClient.invalidateQueries({ queryKey: queryKeys.tags.samePerson() }),
    });
};

export const useDecideSamePerson = () => usePairMutation<SamePersonDecideInput>("decide");
export const useBringBackSamePerson = () => usePairMutation<SamePersonBringBackInput>("bring-back");
