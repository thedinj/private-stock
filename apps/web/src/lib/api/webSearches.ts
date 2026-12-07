"use client";

import { useQuery } from "@tanstack/react-query";

import { webSearchesResponseSchema } from "@private-stock/core";

import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";

/**
 * This room's search engines (§6 "Searching the web for a tag"). Parsed rather than trusted,
 * because each one becomes a link.
 */
export const useWebSearches = () =>
    useQuery({
        queryKey: queryKeys.webSearches(),
        queryFn: async () =>
            webSearchesResponseSchema.parse(await api<unknown>("/api/web-searches")).engines,
        staleTime: 10 * 60_000,
    });
