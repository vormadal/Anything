"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient, buildFilesUploadBody, buildFileUploadBody } from "@/lib/apiClient";
import { assertUploadSize, downscaleImage, prepareImageForUpload, uploadErrorMessage } from "@/lib/images";
import type {
  Recipe,
  RecipeListItemResponse,
  RecipeDetailResponse,
  RecipeIngredient,
  RecipeStep,
  RecipeImageResponse,
  ParsedRecipeResponse,
  ParsedIngredient,
  ParsedStep,
  RecipeScanConfigResponse,
  RecipeScanResponse,
  RecipeTag,
} from "@/lib/api-client/models/index";

// Re-export API model types that consumers import from this hook
export type { ParsedRecipeResponse, ParsedIngredient, ParsedStep, RecipeTag };
export type { RecipeListItemResponse, RecipeDetailResponse };

interface TopTag {
  name: string;
  count: number;
}

export function useRecipes(search?: string, tag?: string) {
  return useQuery({
    queryKey: ["recipes", search ?? "", tag ?? ""],
    // Always refetch when the list page is re-entered (e.g. navigating back
    // after creating a recipe) so newly created recipes show without a manual
    // refresh — see issue #571.
    refetchOnMount: "always",
    queryFn: async (): Promise<RecipeListItemResponse[]> => {
      const recipes = await apiClient.api.recipes.get({
        queryParameters: { search, tag },
      });
      return (recipes ?? []) as RecipeListItemResponse[];
    },
  });
}

export function useTopRecipeTags(count = 10) {
  return useQuery({
    queryKey: ["topRecipeTags", count],
    // Keep the tag chips on the recipe list page current on every return — see
    // issue #571.
    refetchOnMount: "always",
    queryFn: async (): Promise<TopTag[]> => {
      const tags = await apiClient.api.recipes.tags.get({
        queryParameters: { count },
      });
      return (tags ?? []).map((t) => ({
        name: t.name ?? "",
        count: t.count ?? 0,
      }));
    },
  });
}

export function useRecipeTagCatalog() {
  return useQuery({
    queryKey: ["recipeTagCatalog"],
    queryFn: async (): Promise<TopTag[]> => {
      const tags = await apiClient.api.recipes.tags.catalog.get();
      return (tags ?? []).map((t) => ({
        name: t.name ?? "",
        count: t.count ?? 0,
      }));
    },
  });
}

export function useRecipe(id: number) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: ["recipe", id],
    queryFn: () => apiClient.api.recipes.byId(id).get() as Promise<Recipe>,
    enabled: id > 0,
    // Seed from an already-cached recipes list so navigating from a list to
    // a recipe the user just saw doesn't flash a bare loading state. The list
    // items are RecipeListItemResponse, so map the fields the two share; the
    // rest (e.g. servingsType) arrives shortly after from the real fetch.
    placeholderData: (): Recipe | undefined => {
      const lists = queryClient.getQueriesData<RecipeListItemResponse[]>({ queryKey: ["recipes"] });
      for (const [, data] of lists) {
        const match = data?.find((r) => r.id === id);
        if (match) {
          return {
            id: match.id,
            name: match.name,
            link: match.link,
            notes: match.notes,
            cookTimeMinutes: match.cookTimeMinutes,
            servings: match.servings,
            createdOn: match.createdOn,
          };
        }
      }
      return undefined;
    },
  });
}

export function useRecipeDetails(recipeId: number) {
  return useQuery({
    queryKey: ["recipeDetails", recipeId],
    // Refetch whenever the detail page is re-entered (e.g. returning from the
    // edit page) so edits made via the granular hooks show without a manual
    // refresh — mirrors useRecipes' refetchOnMount for issue #571.
    refetchOnMount: "always",
    queryFn: () =>
      apiClient.api.recipes.byId(recipeId).details.get() as Promise<RecipeDetailResponse>,
    enabled: recipeId > 0,
  });
}

export function useRecipeIngredients(recipeId: number) {
  return useQuery({
    queryKey: ["recipeIngredients", recipeId],
    queryFn: () =>
      apiClient.api.recipes.byId(recipeId).ingredients.get() as Promise<RecipeIngredient[]>,
    enabled: recipeId > 0,
  });
}

export function useRecipeSteps(recipeId: number) {
  return useQuery({
    queryKey: ["recipeSteps", recipeId],
    queryFn: () =>
      apiClient.api.recipes.byId(recipeId).steps.get() as Promise<RecipeStep[]>,
    enabled: recipeId > 0,
  });
}

export function useRecipeImages(recipeId: number) {
  return useQuery({
    queryKey: ["recipeImages", recipeId],
    queryFn: () =>
      apiClient.api.recipes.byId(recipeId).images.get() as Promise<RecipeImageResponse[]>,
    enabled: recipeId > 0,
  });
}

export function useCreateRecipe() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (recipe: { name: string; link?: string; notes?: string; cookTimeMinutes?: number | null; servings?: number | null; servingsType?: string | null }) =>
      apiClient.api.recipes.post({
        name: recipe.name,
        link: recipe.link,
        notes: recipe.notes,
        cookTimeMinutes: recipe.cookTimeMinutes,
        servings: recipe.servings,
        servingsType: recipe.servingsType,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipes"] });
    },
  });
}

export function useUpdateRecipe() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, name, link, notes, cookTimeMinutes, servings, servingsType }: { id: number; name: string; link?: string | null; notes?: string | null; cookTimeMinutes?: number | null; servings?: number | null; servingsType?: string | null }) =>
      apiClient.api.recipes.byId(id).put({ name, link, notes, cookTimeMinutes, servings, servingsType }),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["recipes"] });
      queryClient.invalidateQueries({ queryKey: ["recipe", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", variables.id] });
    },
  });
}

export function useDeleteRecipe() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => apiClient.api.recipes.byId(id).delete(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipes"] });
    },
  });
}

export function useAddRecipeIngredient(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (ingredient: { name: string; amount?: number | null; unit?: string; group?: string }) =>
      apiClient.api.recipes.byId(recipeId).ingredients.post({
        name: ingredient.name,
        amount: ingredient.amount,
        unit: ingredient.unit,
        group: ingredient.group,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeIngredients", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useUpdateRecipeIngredient(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ ingredientId, name, amount, unit, group }: { ingredientId: number; name: string; amount?: number | null; unit?: string | null; group?: string | null }) =>
      apiClient.api.recipes.byId(recipeId).ingredients.byIngredientId(ingredientId).put({ name, amount, unit, group }),
    onMutate: async ({ ingredientId, name, amount, unit, group }) => {
      await queryClient.cancelQueries({ queryKey: ["recipeIngredients", recipeId] });
      const previous = queryClient.getQueryData<RecipeIngredient[]>(["recipeIngredients", recipeId]);
      queryClient.setQueryData<RecipeIngredient[]>(["recipeIngredients", recipeId], (old) => {
        if (!old) return old;
        return old.map((i) =>
          i.id === ingredientId
            ? { ...i, name, amount: amount ?? i.amount, unit: unit !== undefined ? (unit ?? undefined) : i.unit, group: group !== undefined ? (group ?? undefined) : i.group }
            : i
        );
      });
      return { previous };
    },
    onError: (_err, _vars, context) => {
      queryClient.setQueryData(["recipeIngredients", recipeId], context?.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useDeleteRecipeIngredient(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (ingredientId: number) =>
      apiClient.api.recipes.byId(recipeId).ingredients.byIngredientId(ingredientId).delete(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeIngredients", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useReorderRecipeIngredients(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (ids: number[]): Promise<void> =>
      apiClient.api.recipes.byId(recipeId).ingredients.reorder.put({ ids }),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: ["recipeIngredients", recipeId] });
      const previous = queryClient.getQueryData<RecipeIngredient[]>(["recipeIngredients", recipeId]);
      const applyOrder = (old: RecipeIngredient[] | undefined) => {
        if (!old) return old;
        return ids.map((id) => old.find((i) => i.id === id)).filter(Boolean) as RecipeIngredient[];
      };
      queryClient.setQueryData<RecipeIngredient[]>(["recipeIngredients", recipeId], applyOrder);
      return { previous };
    },
    onError: (_err, _ids, context) => {
      queryClient.setQueryData(["recipeIngredients", recipeId], context?.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeIngredients", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useReorderRecipeSteps(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (ids: number[]): Promise<void> =>
      apiClient.api.recipes.byId(recipeId).steps.reorder.put({ ids }),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: ["recipeSteps", recipeId] });
      const previous = queryClient.getQueryData<RecipeStep[]>(["recipeSteps", recipeId]);
      queryClient.setQueryData<RecipeStep[]>(
        ["recipeSteps", recipeId],
        (old) => {
          if (!old) return old;
          const reordered = ids
            .map((id) => old.find((s) => s.id === id))
            .filter(Boolean) as RecipeStep[];
          // Every consumer re-sorts steps by `order`, so reordering the array alone
          // would be undone on render. Redeal the existing `order` values along the
          // new sequence, keeping whatever numbering the server uses.
          const orders = reordered.map((s) => s.order ?? 0).sort((a, b) => a - b);
          return reordered.map((step, index) => ({ ...step, order: orders[index] }));
        }
      );
      return { previous };
    },
    onError: (_err, _ids, context) => {
      queryClient.setQueryData(["recipeSteps", recipeId], context?.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeSteps", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useAddRecipeStep(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ text, order }: { text: string; order: number }) =>
      apiClient.api.recipes.byId(recipeId).steps.post({ text, order }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeSteps", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useUpdateRecipeStep(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ stepId, text, order }: { stepId: number; text: string; order: number }) =>
      apiClient.api.recipes.byId(recipeId).steps.byStepId(stepId).put({ text, order }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeSteps", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useDeleteRecipeStep(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (stepId: number) =>
      apiClient.api.recipes.byId(recipeId).steps.byStepId(stepId).delete(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeSteps", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

interface ImportRecipePayload {
  name: string;
  link?: string | null;
  notes?: string | null;
  ingredients: ParsedIngredient[];
  steps: ParsedStep[];
  imageUrl?: string | null;
}

export function useParseRecipeFromUrl() {
  return useMutation({
    mutationFn: async (url: string): Promise<ParsedRecipeResponse> => {
      try {
        const result = await apiClient.api.recipes.parseUrl.post({ url });
        return result as ParsedRecipeResponse;
      } catch (e) {
        const kiota = e as { responseStatusCode?: number };
        if (kiota.responseStatusCode !== undefined) {
          throw Object.assign(e as Error, { status: kiota.responseStatusCode });
        }
        throw e;
      }
    },
  });
}

// Vision models read detail up to about this size; larger only slows the upload.
const MAX_SCAN_DIMENSION = 2576;

const SCAN_ERROR_MESSAGES: Record<number, string> = {
  400: "These photos can't be used. Choose PNG, JPEG or WebP images.",
  413: "The photos are too large together. Try fewer photos.",
  422: "No recipe found in the photos. Try a sharper photo or create the recipe manually.",
  429: "Your household has used all its photo scans for today. Try again tomorrow.",
  503: "Reading recipes from photos isn't set up on this server.",
};
const SCAN_FAILED_MESSAGE = "Couldn't read the recipe right now. Please try again.";

/** Whether this server can read recipes from photos, and how many at a time. */
export function useRecipeScanConfig() {
  return useQuery({
    queryKey: ["recipeScanConfig"],
    queryFn: async (): Promise<RecipeScanConfigResponse | null> =>
      (await apiClient.api.recipes.scan.config.get()) ?? null,
  });
}

/** Reads a recipe from photos for review. Rejects with a message that can be shown as is. */
export function useScanRecipePhotos() {
  return useMutation({
    mutationFn: async (photos: File[]): Promise<RecipeScanResponse> => {
      const images = await Promise.all(photos.map((photo) => downscaleImage(photo, MAX_SCAN_DIMENSION)));
      try {
        const body = await buildFilesUploadBody(images);
        return (await apiClient.api.recipes.scan.post(body)) as RecipeScanResponse;
      } catch (e) {
        const status = (e as { responseStatusCode?: number }).responseStatusCode;
        throw new Error(SCAN_ERROR_MESSAGES[status ?? 0] ?? SCAN_FAILED_MESSAGE);
      }
    },
  });
}

interface ParseRecipeTextPayload {
  name?: string | null;
  ingredientsText?: string | null;
  stepsText?: string | null;
}

export function useParseRecipeFromText() {
  return useMutation({
    mutationFn: async (payload: ParseRecipeTextPayload): Promise<ParsedRecipeResponse> => {
      try {
        const result = await apiClient.api.recipes.parseText.post({
          name: payload.name ?? null,
          ingredientsText: payload.ingredientsText ?? null,
          stepsText: payload.stepsText ?? null,
        });
        return result as ParsedRecipeResponse;
      } catch (e) {
        const kiota = e as { responseStatusCode?: number };
        if (kiota.responseStatusCode !== undefined) {
          throw Object.assign(e as Error, { status: kiota.responseStatusCode });
        }
        throw e;
      }
    },
  });
}

export function useImportRecipe() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: ImportRecipePayload): Promise<{ id: number }> => {
      try {
        const result = await apiClient.api.recipes.importEscaped.post({
          name: payload.name,
          link: payload.link ?? null,
          notes: payload.notes ?? null,
          ingredients: payload.ingredients.map((i) => ({
            name: i.name,
            amount: i.amount,
            unit: i.unit ?? null,
            group: null,
          })),
          steps: payload.steps.map((s) => ({
            text: s.text,
            order: s.order,
          })),
          imageUrl: payload.imageUrl ?? null,
        });
        if (!result?.id) throw new Error("Invalid response from import endpoint");
        return { id: result.id };
      } catch (e) {
        const kiota = e as { responseStatusCode?: number };
        if (kiota.responseStatusCode !== undefined) {
          throw Object.assign(e as Error, { status: kiota.responseStatusCode });
        }
        throw e;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipes"] });
    },
  });
}

export async function uploadRecipeImageFile(recipeId: number, imageFile: File): Promise<void> {
  const file = await prepareImageForUpload(imageFile);
  assertUploadSize(file);

  const multipartBody = await buildFileUploadBody(file);

  try {
    await apiClient.api.recipes.byId(recipeId).images.upload.post(multipartBody);
  } catch (e) {
    const kiota = e as { responseStatusCode?: number };
    const knownFailure = uploadErrorMessage(e);
    if (knownFailure) throw new Error(knownFailure);
    if (kiota.responseStatusCode === 401 || kiota.responseStatusCode === 403) {
      throw new Error("You are not authorised to upload images.");
    }
    throw new Error(`Upload failed (${kiota.responseStatusCode ?? "unknown"}). Please try again.`);
  }
}

export function useUploadRecipeImage(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (file: File) => uploadRecipeImageFile(recipeId, file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeImages", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useDeleteRecipeImage(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (imageId: number) =>
      apiClient.api.recipes.byId(recipeId).images.byImageId(imageId).delete(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeImages", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useAddIngredientsToShoppingList(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ shoppingListId, multiplier }: { shoppingListId: number; multiplier?: number }) =>
      apiClient.api.recipes.byId(recipeId).addToShoppingList.post({ shoppingListId, multiplier }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shoppingLists"] });
      queryClient.invalidateQueries({ queryKey: ["shoppingListItems"] });
    },
  });
}

export function useRecipeTags(recipeId: number) {
  return useQuery({
    queryKey: ["recipeTags", recipeId],
    queryFn: () =>
      apiClient.api.recipes.byId(recipeId).tags.get().then(r => r ?? []) as Promise<RecipeTag[]>,
    enabled: recipeId > 0,
  });
}

export function useAddRecipeTag(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (name: string): Promise<RecipeTag> => {
      const result = await apiClient.api.recipes.byId(recipeId).tags.post({ name });
      if (!result) throw new Error("Failed to create tag");
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeTags", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useDeleteRecipeTag(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (tagId: number) =>
      apiClient.api.recipes.byId(recipeId).tags.byTagId(tagId).delete(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeTags", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}

export function useRenameRecipeTag() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ name, newName }: { name: string; newName: string }) =>
      apiClient.api.recipes.tags.byName(name).put({ newName }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeTagCatalog"] });
      queryClient.invalidateQueries({ queryKey: ["topRecipeTags"] });
      queryClient.invalidateQueries({ queryKey: ["recipes"] });
      queryClient.invalidateQueries({ queryKey: ["recipeTags"] });
    },
  });
}

export function useDeleteRecipeTagByName() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => apiClient.api.recipes.tags.byName(name).delete(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipeTagCatalog"] });
      queryClient.invalidateQueries({ queryKey: ["topRecipeTags"] });
      queryClient.invalidateQueries({ queryKey: ["recipes"] });
      queryClient.invalidateQueries({ queryKey: ["recipeTags"] });
    },
  });
}

interface ReimportRecipePayload {
  importName: boolean;
  importIngredients: boolean;
  importSteps: boolean;
  importImages: boolean;
}

export function useReimportRecipe(recipeId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: ReimportRecipePayload): Promise<void> => {
      try {
        await apiClient.api.recipes.byId(recipeId).reimport.post({
          importName: payload.importName,
          importIngredients: payload.importIngredients,
          importSteps: payload.importSteps,
          importImages: payload.importImages,
        });
      } catch (e) {
        const kiota = e as { responseStatusCode?: number };
        if (kiota.responseStatusCode !== undefined) {
          throw Object.assign(e as Error, { status: kiota.responseStatusCode });
        }
        throw e;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipe", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeIngredients", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeSteps", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeImages", recipeId] });
      queryClient.invalidateQueries({ queryKey: ["recipeDetails", recipeId] });
    },
  });
}
