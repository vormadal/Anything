"use client";

import { useId, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { recipeFieldClass, recipeLabelClass } from "./recipeEditStyles";

export type IngredientDraft = { name: string; amount: string; unit: string };

export const EMPTY_INGREDIENT: IngredientDraft = { name: "", amount: "", unit: "" };

type Suggestion = { id?: number | null; name?: string | null; preferredUnit?: string | null };
type Unit = { id?: number | null; name?: string | null };

/** How many unit shortcuts to offer under the unit field. */
const UNIT_CHIP_COUNT = 6;
/** How many name suggestions to list under the name field. */
const MAX_SUGGESTIONS = 5;

type Props = Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "add" keeps the sheet open after each save so several can be added in a row. */
  mode: "add" | "edit";
  initial: IngredientDraft;
  suggestions: Suggestion[];
  units: Unit[];
  isOnline: boolean;
  isPending: boolean;
  /** Resolves true when saved, so the sheet knows whether to clear/close. */
  onSubmit: (draft: IngredientDraft) => Promise<boolean>;
  onDelete?: () => void;
}>;

export function parseAmount(amount: string): number | null | "invalid" {
  if (!amount.trim()) return null;
  const parsed = Number(amount);
  return Number.isNaN(parsed) || parsed < 0 ? "invalid" : parsed;
}

/**
 * Bottom sheet for adding or editing one recipe ingredient. Mount it with a
 * fresh `key` per opening: its fields are seeded from `initial` only once.
 */
export function IngredientSheet({
  open,
  onOpenChange,
  mode,
  initial,
  suggestions,
  units,
  isOnline,
  isPending,
  onSubmit,
  onDelete,
}: Props) {
  const [draft, setDraft] = useState<IngredientDraft>(initial);
  const [nameFocused, setNameFocused] = useState(false);
  const [amountError, setAmountError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const formId = useId();

  const setField = (field: keyof IngredientDraft, value: string) =>
    setDraft((prev) => ({ ...prev, [field]: value }));

  const query = draft.name.trim().toLowerCase();
  const matches = query
    ? suggestions
        .filter((s) => s.name && s.name.toLowerCase().includes(query) && s.name.toLowerCase() !== query)
        .slice(0, MAX_SUGGESTIONS)
    : [];

  const pickSuggestion = (s: Suggestion) => {
    setDraft((prev) => ({
      ...prev,
      name: s.name ?? "",
      unit: prev.unit.trim() || !s.preferredUnit?.trim() ? prev.unit : s.preferredUnit.trim(),
    }));
    nameRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) {
      nameRef.current?.focus();
      return;
    }
    if (parseAmount(draft.amount) === "invalid") {
      setAmountError("Amount must be a number of zero or more");
      return;
    }
    setAmountError(null);
    const saved = await onSubmit(draft);
    if (!saved) return;
    if (mode === "add") {
      setDraft(EMPTY_INGREDIENT);
      nameRef.current?.focus();
    } else {
      onOpenChange(false);
    }
  };

  const unitChips = units.filter((u) => u.name).slice(0, UNIT_CHIP_COUNT);
  const title = mode === "add" ? "Add ingredient" : "Edit ingredient";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        aria-describedby={undefined}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-lg sm:mx-auto sm:inset-x-0 p-4 pb-6"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          nameRef.current?.focus();
        }}
      >
        <SheetHeader className="text-left">
          <SheetTitle>{title}</SheetTitle>
          {mode === "add" && (
            <p className="text-sm text-gray-500 dark:text-gray-400">Stays open so you can add the next one.</p>
          )}
        </SheetHeader>

        <form id={formId} onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <div>
            <label htmlFor={`${formId}-name`} className={recipeLabelClass}>
              Ingredient
            </label>
            <input
              id={`${formId}-name`}
              ref={nameRef}
              type="text"
              value={draft.name}
              onChange={(e) => setField("name", e.target.value)}
              onFocus={() => setNameFocused(true)}
              onBlur={() => setNameFocused(false)}
              placeholder="Ingredient name"
              autoComplete="off"
              required
              disabled={!isOnline}
              className={recipeFieldClass}
            />
            {/* In normal flow, not absolute: a floating list would cover the fields below it. */}
            {nameFocused && matches.length > 0 && (
              <ul className="mt-1 border border-gray-200 dark:border-gray-600 rounded-md divide-y divide-gray-100 dark:divide-gray-700">
                {matches.map((s) => (
                  <li key={s.id ?? s.name}>
                    <button
                      type="button"
                      // mousedown, so it runs before the input's blur hides the list
                      onMouseDown={(e) => {
                        e.preventDefault();
                        pickSuggestion(s);
                      }}
                      className="w-full text-left px-3 py-2.5 text-sm text-gray-900 dark:text-white hover:bg-blue-50 dark:hover:bg-gray-700"
                    >
                      {s.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor={`${formId}-amount`} className={recipeLabelClass}>
                Amount
              </label>
              <input
                id={`${formId}-amount`}
                type="number"
                inputMode="decimal"
                step="any"
                value={draft.amount}
                onChange={(e) => setField("amount", e.target.value)}
                placeholder="Qty"
                disabled={!isOnline}
                aria-invalid={amountError ? true : undefined}
                aria-describedby={amountError ? `${formId}-amount-error` : undefined}
                className={recipeFieldClass}
              />
            </div>
            <div className="min-w-0">
              <label htmlFor={`${formId}-unit`} className={recipeLabelClass}>
                Unit
              </label>
              <input
                id={`${formId}-unit`}
                type="text"
                value={draft.unit}
                onChange={(e) => setField("unit", e.target.value)}
                placeholder="Unit"
                list={`${formId}-units`}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={!isOnline}
                className={recipeFieldClass}
              />
              <datalist id={`${formId}-units`}>
                {units.map((u) => (
                  <option key={u.id ?? u.name} value={u.name ?? ""} />
                ))}
              </datalist>
            </div>
          </div>
          {amountError && (
            <p id={`${formId}-amount-error`} className="-mt-2 text-sm text-red-600 dark:text-red-400">
              {amountError}
            </p>
          )}

          {unitChips.length > 0 && (
            <div className="flex flex-wrap gap-2" aria-label="Common units">
              {unitChips.map((u) => (
                <button
                  key={u.id ?? u.name}
                  type="button"
                  onClick={() => setField("unit", u.name ?? "")}
                  aria-pressed={draft.unit === u.name}
                  disabled={!isOnline}
                  className="h-9 px-3.5 rounded-full border text-sm font-medium border-gray-300 text-gray-700 dark:border-gray-600 dark:text-gray-200 aria-pressed:bg-blue-600 aria-pressed:border-blue-600 aria-pressed:text-white"
                >
                  {u.name}
                </button>
              ))}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            {mode === "edit" && onDelete && (
              <Button
                type="button"
                variant="outline"
                onClick={onDelete}
                disabled={!isOnline}
                className="h-12 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/20"
              >
                <Trash2 className="h-4 w-4" />
                Remove
              </Button>
            )}
            <Button type="submit" disabled={isPending || !isOnline} className="h-12 flex-1 text-base">
              {mode === "add" ? "Add" : "Save"}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
