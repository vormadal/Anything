"use client";

import { Button } from "@/components/ui/button";
import { Trash2, Plus, Check, GripVertical, X } from "lucide-react";
import { DndContext, closestCenter } from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  useRecipe,
  useRecipeIngredients,
  useRecipeSteps,
  useRecipeImages,
  useUpdateRecipe,
  useAddRecipeIngredient,
  useUpdateRecipeIngredient,
  useDeleteRecipeIngredient,
  useAddRecipeStep,
  useUpdateRecipeStep,
  useDeleteRecipeStep,
  useDeleteRecipeImage,
  useRecipeTags,
  useAddRecipeTag,
  useDeleteRecipeTag,
  useReorderRecipeIngredients,
  useReorderRecipeSteps,
} from "@/hooks/useRecipes";
import { useRecommendations } from "@/hooks/useRecommendations";
import { useUnits } from "@/hooks/useUnits";
import { RecipeImageUpload } from "@/components/RecipeImageUpload";
import { useQueryClient } from "@tanstack/react-query";
import { useState, useCallback, useMemo, useRef, useLayoutEffect } from "react";
import { toast } from "sonner";
import Image from "next/image";
import type { RecipeIngredient, RecipeStep } from "@/lib/api-client/models/index";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { cn } from "@/lib/utils";
import { useSortableOrder } from "@/hooks/useSortableOrder";
import {
  IngredientSheet,
  EMPTY_INGREDIENT,
  parseAmount,
  type IngredientDraft,
} from "./IngredientSheet";
import {
  recipeCardClass,
  recipeFieldClass,
  recipeLabelClass,
  recipeSectionHeadingClass,
} from "./recipeEditStyles";

const getIngredientId = (ingredient: RecipeIngredient) => ingredient.id ?? 0;
const getStepId = (step: RecipeStep) => step.id ?? 0;

const OFFLINE_TITLE = "Editing a recipe requires an internet connection";
const REORDER_OFFLINE_TITLE = "Reordering requires an internet connection";
const DRAG_HANDLE_CLASS =
  "flex items-center justify-center h-11 w-8 -ml-1 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 cursor-grab active:cursor-grabbing touch-none shrink-0 disabled:cursor-not-allowed disabled:opacity-50";
const STEP_TEXTAREA_CLASS =
  "w-full min-w-0 min-h-11 px-3 py-2.5 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-base sm:text-sm leading-relaxed resize-none overflow-hidden focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60";

function formatAmount(ingredient: RecipeIngredient): string {
  return [ingredient.amount ?? "", ingredient.unit ?? ""].join(" ").trim();
}

/** Grows a textarea to fit its text, so a long step is readable while it is edited. */
function useAutoGrow(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    // jsdom reports 0; leave the rows-based height alone there.
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return ref;
}

/** Enter saves, Shift+Enter keeps the newline. */
function isSubmitKey(e: React.KeyboardEvent) {
  return e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing;
}

type SortableIngredientItemProps = Readonly<{
  ingredient: RecipeIngredient;
  onEdit: (ingredient: RecipeIngredient) => void;
  isOnline: boolean;
}>;

function SortableIngredientItem({ ingredient, onEdit, isOnline }: SortableIngredientItemProps) {
  const id = getIngredientId(ingredient);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };
  const amount = formatAmount(ingredient);

  return (
    <li
      ref={setNodeRef}
      style={style}
      className="flex items-center border-b border-gray-100 dark:border-gray-700 last:border-b-0"
    >
      <button
        type="button"
        className={DRAG_HANDLE_CLASS}
        aria-label="Drag to reorder"
        disabled={!isOnline}
        title={isOnline ? undefined : REORDER_OFFLINE_TITLE}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onEdit(ingredient)}
        disabled={!isOnline}
        title={isOnline ? undefined : OFFLINE_TITLE}
        className="flex-1 min-w-0 min-h-11 py-2 flex items-center justify-between gap-3 text-left rounded-md hover:bg-gray-50 dark:hover:bg-gray-700/50 disabled:cursor-not-allowed"
      >
        <span className="min-w-0 break-words text-gray-900 dark:text-white">{ingredient.name}</span>
        {amount && (
          <span className="shrink-0 rounded-md bg-gray-100 dark:bg-gray-700 px-2 py-1 text-sm font-medium tabular-nums text-gray-700 dark:text-gray-200">
            {amount}
          </span>
        )}
      </button>
    </li>
  );
}

type SortableStepItemProps = Readonly<{
  step: RecipeStep;
  index: number;
  editText?: string;
  onTextChange: (text: string) => void;
  onBlur: () => void;
  onSubmit: () => void;
  onDelete: () => void;
  isDeletePending: boolean;
  showSaved?: boolean;
  isOnline: boolean;
}>;

function SortableStepItem({
  step,
  index,
  editText,
  onTextChange,
  onBlur,
  onSubmit,
  onDelete,
  isDeletePending,
  showSaved,
  isOnline,
}: SortableStepItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: getStepId(step) });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };
  const text = editText ?? step.text ?? "";
  const textareaRef = useAutoGrow(text);

  return (
    <li ref={setNodeRef} style={style} className="flex items-start gap-1">
      <button
        type="button"
        className={DRAG_HANDLE_CLASS}
        aria-label="Drag to reorder"
        disabled={!isOnline}
        title={isOnline ? undefined : REORDER_OFFLINE_TITLE}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <span
        className="shrink-0 mt-2.5 mr-1 flex h-6 w-6 items-center justify-center rounded-full bg-blue-50 dark:bg-blue-900/30 text-xs font-bold text-blue-700 dark:text-blue-200"
        aria-hidden="true"
      >
        {index + 1}
      </span>
      <div className="relative flex-1 min-w-0">
        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          onBlur={onBlur}
          onKeyDown={(e) => {
            if (isSubmitKey(e)) {
              e.preventDefault();
              onSubmit();
            }
          }}
          aria-label={`Step ${index + 1}`}
          disabled={!isOnline}
          title={isOnline ? undefined : OFFLINE_TITLE}
          className={cn(STEP_TEXTAREA_CLASS, "pr-8")}
        />
        <span
          className={`absolute right-2.5 top-3 pointer-events-none transition-opacity duration-300 ${showSaved ? "opacity-100" : "opacity-0"}`}
          aria-hidden="true"
        >
          <Check className="h-4 w-4 text-green-500" />
        </span>
      </div>
      <Button
        variant="ghost"
        size="icon"
        onClick={onDelete}
        disabled={isDeletePending || !isOnline}
        title={isOnline ? undefined : OFFLINE_TITLE}
        aria-label="Remove step"
        className="h-11 w-10 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 shrink-0"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </li>
  );
}

type IngredientSheetState =
  | { open: false }
  | { open: true; key: number; mode: "add"; initial: IngredientDraft }
  | { open: true; key: number; mode: "edit"; initial: IngredientDraft; ingredientId: number };

interface Props {
  recipeId: number;
}

export function RecipeEditMode({ recipeId }: Props) {
  const queryClient = useQueryClient();

  const [editName, setEditName] = useState<string | null>(null);
  const [editLink, setEditLink] = useState<string | null>(null);
  const [editNotes, setEditNotes] = useState<string | null>(null);
  const [editCookTimeMinutes, setEditCookTimeMinutes] = useState<string | null>(null);
  const [editServings, setEditServings] = useState<string | null>(null);
  const [editServingsType, setEditServingsType] = useState<string | null>(null);

  const [sheet, setSheet] = useState<IngredientSheetState>({ open: false });
  const sheetKey = useRef(0);

  const [newStepText, setNewStepText] = useState("");
  const [editingSteps, setEditingSteps] = useState<Record<number, string>>({});
  const [savedStepIds, setSavedStepIds] = useState<Record<number, boolean>>({});
  const [stepAddedSuccess, setStepAddedSuccess] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const newStepRef = useAutoGrow(newStepText);

  const { data: recipe } = useRecipe(recipeId);
  const { data: ingredients } = useRecipeIngredients(recipeId);
  const { data: steps } = useRecipeSteps(recipeId);
  const { data: images } = useRecipeImages(recipeId);
  const { data: tags } = useRecipeTags(recipeId);
  const { data: recommendations } = useRecommendations();
  const { data: units } = useUnits();
  const isOnline = useOnlineStatus();

  const effectiveEditName = editName ?? (recipe?.name ?? "");
  const effectiveEditLink = editLink ?? (recipe?.link ?? "");
  const effectiveEditNotes = editNotes ?? (recipe?.notes ?? "");
  const effectiveEditCookTimeMinutes = editCookTimeMinutes ?? (recipe?.cookTimeMinutes != null ? String(recipe.cookTimeMinutes) : "");
  const effectiveEditServings = editServings ?? (recipe?.servings != null ? String(recipe.servings) : "");
  const effectiveEditServingsType = editServingsType ?? (recipe?.servingsType ?? "People");

  const updateRecipe = useUpdateRecipe();
  const addIngredient = useAddRecipeIngredient(recipeId);
  const updateIngredient = useUpdateRecipeIngredient(recipeId);
  const deleteIngredient = useDeleteRecipeIngredient(recipeId);
  const addStep = useAddRecipeStep(recipeId);
  const updateStep = useUpdateRecipeStep(recipeId);
  const deleteStep = useDeleteRecipeStep(recipeId);
  const deleteImage = useDeleteRecipeImage(recipeId);
  const addTag = useAddRecipeTag(recipeId);
  const deleteTag = useDeleteRecipeTag(recipeId);
  const reorderIngredients = useReorderRecipeIngredients(recipeId);
  const reorderSteps = useReorderRecipeSteps(recipeId);

  const sortedSteps = useMemo(
    () => (steps ? [...steps].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : []),
    [steps]
  );

  const {
    orderedItems: orderedIngredients,
    sortableIds: ingredientIds,
    sensors,
    handleDragEnd: handleIngredientDragEnd,
  } = useSortableOrder({
    items: ingredients,
    getId: getIngredientId,
    onReorder: (reordered) =>
      reorderIngredients.mutate(reordered.map(getIngredientId)),
  });

  const {
    orderedItems: orderedSteps,
    sortableIds: stepIds,
    handleDragEnd: handleStepDragEnd,
  } = useSortableOrder({
    items: sortedSteps,
    getId: getStepId,
    onReorder: (reordered) => reorderSteps.mutate(reordered.map(getStepId)),
  });

  const saveMetadataIfChanged = useCallback(async () => {
    const parsedCookTime = effectiveEditCookTimeMinutes ? Number(effectiveEditCookTimeMinutes) : null;
    const parsedServings = effectiveEditServings ? Number(effectiveEditServings) : null;
    const nameChanged = effectiveEditName !== (recipe?.name ?? "");
    const linkChanged = effectiveEditLink !== (recipe?.link ?? "");
    const notesChanged = effectiveEditNotes !== (recipe?.notes ?? "");
    const cookTimeChanged = parsedCookTime !== (recipe?.cookTimeMinutes ?? null);
    const servingsChanged = parsedServings !== (recipe?.servings ?? null);
    const servingsTypeChanged = effectiveEditServingsType !== (recipe?.servingsType ?? "People");

    if (!nameChanged && !linkChanged && !notesChanged && !cookTimeChanged && !servingsChanged && !servingsTypeChanged) {
      return;
    }

    try {
      await updateRecipe.mutateAsync({
        id: recipeId,
        name: effectiveEditName,
        link: effectiveEditLink || null,
        notes: effectiveEditNotes || null,
        cookTimeMinutes: parsedCookTime && !Number.isNaN(parsedCookTime) ? parsedCookTime : null,
        servings: parsedServings && !Number.isNaN(parsedServings) ? parsedServings : null,
        servingsType: effectiveEditServingsType,
      });
    } catch {
      toast.error("Failed to update recipe. Please try again.");
    }
  }, [effectiveEditName, effectiveEditLink, effectiveEditNotes, effectiveEditCookTimeMinutes, effectiveEditServings, effectiveEditServingsType, recipe, recipeId, updateRecipe]);

  const openAddIngredient = () => {
    sheetKey.current += 1;
    setSheet({ open: true, key: sheetKey.current, mode: "add", initial: EMPTY_INGREDIENT });
  };

  const openEditIngredient = (ingredient: RecipeIngredient) => {
    sheetKey.current += 1;
    setSheet({
      open: true,
      key: sheetKey.current,
      mode: "edit",
      ingredientId: getIngredientId(ingredient),
      initial: {
        name: ingredient.name ?? "",
        amount: ingredient.amount != null ? String(ingredient.amount) : "",
        unit: ingredient.unit ?? "",
      },
    });
  };

  const closeSheet = () => setSheet({ open: false });

  const handleSubmitIngredient = async (draft: IngredientDraft): Promise<boolean> => {
    if (!sheet.open) return false;
    const amount = parseAmount(draft.amount);
    if (amount === "invalid") return false;
    try {
      if (sheet.mode === "add") {
        await addIngredient.mutateAsync({ name: draft.name.trim(), amount, unit: draft.unit.trim() || undefined });
      } else {
        await updateIngredient.mutateAsync({
          ingredientId: sheet.ingredientId,
          name: draft.name.trim(),
          amount,
          unit: draft.unit.trim() || null,
        });
      }
      return true;
    } catch {
      toast.error(
        sheet.mode === "add"
          ? "Failed to add ingredient. Please try again."
          : "Failed to update ingredient. Please try again."
      );
      return false;
    }
  };

  const handleDeleteIngredient = async () => {
    if (!sheet.open || sheet.mode !== "edit") return;
    try {
      await deleteIngredient.mutateAsync(sheet.ingredientId);
      closeSheet();
    } catch {
      toast.error("Failed to remove ingredient. Please try again.");
    }
  };

  const handleAddStep = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!newStepText.trim()) return;
    const nextOrder = (steps?.length ?? 0) + 1;
    try {
      await addStep.mutateAsync({ text: newStepText, order: nextOrder });
      setNewStepText("");
      setStepAddedSuccess(true);
      setTimeout(() => setStepAddedSuccess(false), 2000);
    } catch {
      toast.error("Failed to add step. Please try again.");
    }
  };

  const handleDeleteStep = async (stepId: number) => {
    try {
      await deleteStep.mutateAsync(stepId);
    } catch {
      toast.error("Failed to remove step. Please try again.");
    }
  };

  const clearStepEdit = (stepId: number) =>
    setEditingSteps((prev) => {
      const next = { ...prev };
      delete next[stepId];
      return next;
    });

  const handleSaveStep = async (stepId: number, order: number) => {
    const text = editingSteps[stepId];
    if (text === undefined) return;
    if (!text.trim()) return;
    try {
      await updateStep.mutateAsync({ stepId, text, order });
      clearStepEdit(stepId);
      setSavedStepIds((prev) => ({ ...prev, [stepId]: true }));
      setTimeout(() => {
        setSavedStepIds((prev) => {
          const next = { ...prev };
          delete next[stepId];
          return next;
        });
      }, 2000);
    } catch {
      toast.error("Failed to update step. Please try again.");
    }
  };

  const handleStepBlur = (step: RecipeStep) => {
    const stepId = getStepId(step);
    const current = editingSteps[stepId];
    if (current === undefined) return;
    if (current === step.text) {
      clearStepEdit(stepId);
    } else {
      void handleSaveStep(stepId, step.order ?? 0);
    }
  };

  const handleDeleteImage = async (imageId: number) => {
    try {
      await deleteImage.mutateAsync(imageId);
    } catch {
      toast.error("Failed to remove image. Please try again.");
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    try {
      await addTag.mutateAsync(newTagName.trim());
      setNewTagName("");
    } catch {
      toast.error("Failed to add tag. Please try again.");
    }
  };

  const handleDeleteTag = async (tagId: number) => {
    try {
      await deleteTag.mutateAsync(tagId);
    } catch {
      toast.error("Failed to remove tag. Please try again.");
    }
  };

  const offlineTitle = isOnline ? undefined : OFFLINE_TITLE;
  const ingredientCount = ingredients?.length ?? 0;

  return (
    <div className="px-4 sm:px-6 py-4 flex flex-col gap-4">
      {/* ── Photos: one horizontally scrolling strip, add tile last ── */}
      <section aria-label="Photos" className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0">
        {images?.map((image) => (
          <div key={image.id} className="relative h-20 w-28 shrink-0">
            {image.thumbnailUrl && (
              <Image
                src={image.thumbnailUrl}
                alt="Recipe image"
                fill
                sizes="112px"
                className="object-cover rounded-md border border-gray-200 dark:border-gray-700"
              />
            )}
            <button
              type="button"
              className="absolute top-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-red-600 disabled:opacity-50"
              onClick={() => handleDeleteImage(image.id ?? 0)}
              disabled={deleteImage.isPending || !isOnline}
              title={offlineTitle}
              aria-label="Remove image"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        <RecipeImageUpload
          recipeId={recipeId}
          onSuccess={() => queryClient.invalidateQueries({ queryKey: ["recipeImages", recipeId] })}
        />
      </section>

      {/* ── Details + tags: stacked on phones, side by side from lg ── */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
        <section aria-label="Details" className={cn(recipeCardClass, "flex flex-col gap-3")}>
          <div>
            <label htmlFor="recipe-edit-name" className={recipeLabelClass}>Recipe name</label>
            <input
              id="recipe-edit-name"
              type="text"
              value={effectiveEditName}
              onChange={(e) => setEditName(e.target.value)}
              onBlur={() => saveMetadataIfChanged()}
              placeholder="Recipe name"
              disabled={!isOnline}
              title={offlineTitle}
              className={cn(recipeFieldClass, "text-lg sm:text-lg font-semibold")}
            />
          </div>

          {/* Saved as one PUT when focus leaves the group, not per field. */}
          <div
            className="flex flex-col gap-3"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) saveMetadataIfChanged();
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label htmlFor="recipe-edit-cook-time" className={recipeLabelClass}>Cook time</label>
                <div className="relative">
                  <input
                    id="recipe-edit-cook-time"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={10000}
                    value={effectiveEditCookTimeMinutes}
                    onChange={(e) => setEditCookTimeMinutes(e.target.value)}
                    disabled={!isOnline}
                    title={offlineTitle}
                    className={cn(recipeFieldClass, "pr-12")}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-500 dark:text-gray-400">
                    min
                  </span>
                </div>
              </div>
              <div className="min-w-0">
                <label htmlFor="recipe-edit-servings" className={recipeLabelClass}>Serves</label>
                <div className="flex min-w-0">
                  <input
                    id="recipe-edit-servings"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={10000}
                    value={effectiveEditServings}
                    onChange={(e) => setEditServings(e.target.value)}
                    disabled={!isOnline}
                    title={offlineTitle}
                    className={cn(recipeFieldClass, "w-16 shrink-0 rounded-r-none")}
                  />
                  <select
                    value={effectiveEditServingsType}
                    onChange={(e) => setEditServingsType(e.target.value)}
                    disabled={!isOnline}
                    title={offlineTitle}
                    aria-label="Servings type"
                    className={cn(recipeFieldClass, "flex-1 px-2 -ml-px rounded-l-none bg-gray-50 dark:bg-gray-700")}
                  >
                    <option value="People">People</option>
                    <option value="Quantity">Quantity</option>
                    <option value="Pieces">Pieces</option>
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="recipe-edit-link" className={recipeLabelClass}>Link</label>
              <input
                id="recipe-edit-link"
                type="url"
                inputMode="url"
                value={effectiveEditLink}
                onChange={(e) => setEditLink(e.target.value)}
                placeholder="Recipe link (optional)"
                disabled={!isOnline}
                title={offlineTitle}
                className={recipeFieldClass}
              />
            </div>
            <div>
              <label htmlFor="recipe-edit-notes" className={recipeLabelClass}>Notes</label>
              <textarea
                id="recipe-edit-notes"
                value={effectiveEditNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Notes (optional)"
                rows={3}
                disabled={!isOnline}
                title={offlineTitle}
                className={cn(recipeFieldClass, "h-auto py-2 resize-y")}
              />
            </div>
          </div>
        </section>

        <section aria-labelledby="recipe-edit-tags" className={cn(recipeCardClass, "flex flex-col gap-3")}>
          <h2 id="recipe-edit-tags" className={recipeSectionHeadingClass}>Tags</h2>
          {tags && tags.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => (
                <span
                  key={tag.id!}
                  className="inline-flex items-center gap-1 pl-3 pr-1 h-8 rounded-full text-sm font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-200"
                >
                  {tag.name}
                  <button
                    type="button"
                    onClick={() => handleDeleteTag(tag.id!)}
                    disabled={deleteTag.isPending || !isOnline}
                    title={offlineTitle}
                    aria-label={`Remove tag ${tag.name}`}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-blue-600 hover:bg-blue-200 dark:text-blue-300 dark:hover:bg-blue-800"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <form onSubmit={handleAddTag} className="flex gap-2">
            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="Add a tag (e.g. vegetarian)"
              aria-label="New tag"
              maxLength={50}
              className={recipeFieldClass}
            />
            <Button
              type="submit"
              variant="outline"
              className="h-11 shrink-0"
              disabled={!newTagName.trim() || addTag.isPending || !isOnline}
              title={offlineTitle}
            >
              <Plus className="h-4 w-4" />
              Add
            </Button>
          </form>
        </section>
      </div>

      {/* ── Ingredients + steps: same split as the read-only view from lg ── */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
        <section aria-labelledby="recipe-edit-ingredients" className={recipeCardClass}>
          <h2 id="recipe-edit-ingredients" className={cn(recipeSectionHeadingClass, "mb-1")}>
            Ingredients{ingredientCount > 0 ? ` · ${ingredientCount}` : ""}
          </h2>
          {ingredientCount === 0 && (
            <p className="text-sm text-gray-500 dark:text-gray-400 py-2">No ingredients yet.</p>
          )}
          {ingredientCount > 0 && (
            <ul>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleIngredientDragEnd}>
                <SortableContext items={ingredientIds} strategy={verticalListSortingStrategy}>
                  {orderedIngredients?.map((ingredient) => (
                    <SortableIngredientItem
                      key={getIngredientId(ingredient)}
                      ingredient={ingredient}
                      onEdit={openEditIngredient}
                      isOnline={isOnline}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            </ul>
          )}
          <button
            type="button"
            onClick={openAddIngredient}
            disabled={!isOnline}
            title={offlineTitle}
            className="mt-1 flex w-full min-h-11 items-center gap-2 rounded-md px-1 text-left font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
            Add ingredient
          </button>
        </section>

        <section aria-labelledby="recipe-edit-steps" className={recipeCardClass}>
          <h2 id="recipe-edit-steps" className={cn(recipeSectionHeadingClass, "mb-3")}>
            Steps{sortedSteps.length > 0 ? ` · ${sortedSteps.length}` : ""}
          </h2>
          {sortedSteps.length === 0 && (
            <p className="text-sm text-gray-500 dark:text-gray-400 pb-3">No steps yet.</p>
          )}
          {sortedSteps.length > 0 && (
            <ol className="flex flex-col gap-3 mb-3">
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleStepDragEnd}>
                <SortableContext items={stepIds} strategy={verticalListSortingStrategy}>
                  {orderedSteps?.map((step, index) => (
                    <SortableStepItem
                      key={step.id}
                      step={step}
                      index={index}
                      editText={editingSteps[getStepId(step)]}
                      showSaved={!!savedStepIds[getStepId(step)]}
                      onTextChange={(text) => setEditingSteps((prev) => ({ ...prev, [getStepId(step)]: text }))}
                      onBlur={() => handleStepBlur(step)}
                      onSubmit={() => handleSaveStep(getStepId(step), step.order ?? 0)}
                      onDelete={() => handleDeleteStep(getStepId(step))}
                      isDeletePending={deleteStep.isPending}
                      isOnline={isOnline}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            </ol>
          )}
          <form onSubmit={handleAddStep} className="flex items-start gap-2">
            <div className="relative flex-1 min-w-0">
              <textarea
                ref={newStepRef}
                rows={1}
                value={newStepText}
                onChange={(e) => setNewStepText(e.target.value)}
                onKeyDown={(e) => {
                  if (isSubmitKey(e)) {
                    e.preventDefault();
                    void handleAddStep();
                  }
                }}
                placeholder="Step description..."
                aria-label="New step"
                className={cn(STEP_TEXTAREA_CLASS, "pr-8")}
              />
              <span
                className={`absolute right-2.5 top-3 pointer-events-none transition-opacity duration-300 ${stepAddedSuccess ? "opacity-100" : "opacity-0"}`}
                aria-hidden="true"
              >
                <Check className="h-4 w-4 text-green-500" />
              </span>
            </div>
            <Button
              type="submit"
              size="icon"
              className="h-11 w-11 shrink-0"
              disabled={addStep.isPending || !isOnline}
              title={offlineTitle}
              aria-label="Add step"
            >
              <Plus className="h-5 w-5" />
            </Button>
          </form>
        </section>
      </div>

      {sheet.open && (
        <IngredientSheet
          key={sheet.key}
          open
          onOpenChange={(open) => {
            if (!open) closeSheet();
          }}
          mode={sheet.mode}
          initial={sheet.initial}
          suggestions={recommendations ?? []}
          units={units ?? []}
          isOnline={isOnline}
          isPending={addIngredient.isPending || updateIngredient.isPending}
          onSubmit={handleSubmitIngredient}
          onDelete={sheet.mode === "edit" ? handleDeleteIngredient : undefined}
        />
      )}
    </div>
  );
}
