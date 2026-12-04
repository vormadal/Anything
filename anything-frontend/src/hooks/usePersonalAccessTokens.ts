"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient, HOUSEHOLD_HEADER } from "@/lib/apiClient";
import type {
  PersonalAccessTokenResponse,
  CreatedPersonalAccessTokenResponse,
} from "@/lib/api-client/models/index";

export type { PersonalAccessTokenResponse, CreatedPersonalAccessTokenResponse };

const TOKENS_KEY = ["personalAccessTokens"] as const;

/**
 * A token is bound to the household it was created in, so every call pins the
 * household from the route rather than trusting whichever one is active.
 */
function householdConfig(householdId: number) {
  return { headers: { [HOUSEHOLD_HEADER]: String(householdId) } };
}

/** The caller's active MCP access tokens in `householdId`. Never includes a secret. */
export function usePersonalAccessTokens(householdId: number) {
  return useQuery({
    queryKey: [...TOKENS_KEY, householdId],
    queryFn: async (): Promise<PersonalAccessTokenResponse[]> => {
      const tokens = await apiClient.api.personalAccessTokens.get(householdConfig(householdId));
      return tokens ?? [];
    },
  });
}

/**
 * Creates a token. The response is the only time the secret is available —
 * the caller must show it straight away; it is not cached anywhere.
 */
export function useCreatePersonalAccessToken(householdId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (name: string): Promise<CreatedPersonalAccessTokenResponse> => {
      const created = await apiClient.api.personalAccessTokens.post({ name }, householdConfig(householdId));
      if (!created?.token) throw new Error("The server did not return a token.");
      return created;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TOKENS_KEY });
    },
  });
}

export function useRevokePersonalAccessToken(householdId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      await apiClient.api.personalAccessTokens.byId(id).delete(householdConfig(householdId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TOKENS_KEY });
    },
  });
}
