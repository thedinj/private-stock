import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
    SamePersonBringBackInput,
    SamePersonDecideInput,
    SamePersonList,
    SamePersonPage,
} from "@private-stock/core";

import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";

/**
 * One list of One person, two tags (§5f): a couple of dozen rows, so not paged. With `tagId`, only
 * the pairs that performer is in. Administrators only, so a page anybody opens says when to ask.
 */
export const useSamePerson = (list: SamePersonList, tagId?: string, enabled = true) =>
    useQuery({
        queryKey: queryKeys.tags.samePersonOf(list, tagId),
        queryFn: () =>
            api<SamePersonPage>(
                `/api/same-person?list=${list}${tagId ? `&tagId=${encodeURIComponent(tagId)}` : ""}`
            ),
        enabled,
    });

/**
 * Later, Different people and Bring back move a pair between lists, and each list carries the counts
 * of all of them: every list, one prefix. The Performers list can ask for possible duplicates, and
 * counts them, so its browses go too. See docs/CACHE_KEYS.md.
 */
const usePairMutation = <Input>(path: string) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: Input) =>
            api<{ ok: true }>(`/api/same-person/${path}`, {
                method: "POST",
                body: JSON.stringify(input),
            }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.tags.samePerson() });
            void queryClient.invalidateQueries({ queryKey: queryKeys.tags.browseAll() });
        },
    });
};

export const useDecideSamePerson = () => usePairMutation<SamePersonDecideInput>("decide");
export const useBringBackSamePerson = () => usePairMutation<SamePersonBringBackInput>("bring-back");
