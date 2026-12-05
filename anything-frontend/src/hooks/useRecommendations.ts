"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/apiClient";
import type {
  ShoppingListRecommendation,
  TransferRecommendationsResponse,
} from "@/lib/api-client/models/index";

export type { TransferRecommendationsResponse };

export function useRecommendations() {
  return useQuery({
    queryKey: ["shoppingListRecommendations"],
    queryFn: () =>
      apiClient.api.shoppingListRecommendations.get() as Promise<ShoppingListRecommendation[]>,
  });
}

/**
 * Ranked, typo-tolerant recommendation search backed by the server so the full
 * recommendation list is never loaded client-side just to filter it. Disabled
 * until there is a non-blank query.
 *
 * When `shoppingListId` is given, the typeahead is scoped to that list's
 * suggestions; without it the whole household is searched.
 */
export function useRecommendationSearch(query: string, shoppingListId?: number) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: ["shoppingListRecommendations", "search", trimmed, shoppingListId ?? null],
    enabled: trimmed.length > 0,
    queryFn: () =>
      apiClient.api.shoppingListRecommendations.search.get({
        queryParameters: { query: trimmed, ...(shoppingListId !== undefined ? { shoppingListId } : {}) },
      }) as Promise<ShoppingListRecommendation[]>,
  });
}

export interface RecommendationFilters {
  shoppingListId?: number;
  includeInSuggestions?: boolean;
}

export function useAllRecommendations(filters: RecommendationFilters = {}) {
  const { shoppingListId, includeInSuggestions } = filters;
  const hasFilters = shoppingListId !== undefined || includeInSuggestions !== undefined;

  return useQuery({
    queryKey: ["shoppingListRecommendations", "all", shoppingListId ?? null, includeInSuggestions ?? null],
    queryFn: () =>
      apiClient.api.shoppingListRecommendations.all.get(
        hasFilters
          ? {
              queryParameters: {
                ...(shoppingListId !== undefined ? { shoppingListId } : {}),
                ...(includeInSuggestions !== undefined ? { includeInSuggestions } : {}),
              },
            }
          : undefined
      ) as Promise<ShoppingListRecommendation[]>,
  });
}

export function useCreateRecommendation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ name, preferredUnit, shoppingListId }: { name: string; preferredUnit?: string | null; shoppingListId: number }) =>
      apiClient.api.shoppingListRecommendations.post({ name, preferredUnit: preferredUnit ?? null, shoppingListId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shoppingListRecommendations"] });
    },
  });
}

export function useUpdateRecommendation() {
  const queryClient = useQueryClient();

  return useMutation({
    // No category: it's assigned over MCP, and the server keeps whatever is set.
    mutationFn: ({ id, name, preferredUnit, includeInSuggestions = true, shoppingListId }: { id: number; name: string; preferredUnit?: string | null; includeInSuggestions?: boolean; shoppingListId: number }) =>
      apiClient.api.shoppingListRecommendations.byId(id).put({ name, preferredUnit: preferredUnit ?? null, includeInSuggestions, shoppingListId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shoppingListRecommendations"] });
    },
  });
}

export function useDeleteRecommendation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) =>
      apiClient.api.shoppingListRecommendations.byId(id).delete(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shoppingListRecommendations"] });
    },
  });
}

/** Removes every suggestion that belongs to a single list. */
export function useDeleteRecommendationsForList() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (shoppingListId: number) =>
      apiClient.api.shoppingListRecommendations.byList.byShoppingListId(shoppingListId).delete(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shoppingListRecommendations"] });
    },
  });
}

/**
 * Bulk-moves every suggestion from one list to another. A moved suggestion whose
 * name already exists in the destination list is dropped, not duplicated.
 * Returns how many were moved vs dropped.
 */
export function useTransferRecommendations() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ fromShoppingListId, toShoppingListId }: { fromShoppingListId: number; toShoppingListId: number }) =>
      apiClient.api.shoppingListRecommendations.transfer.post({ fromShoppingListId, toShoppingListId }) as Promise<TransferRecommendationsResponse>,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shoppingListRecommendations"] });
    },
  });
}

