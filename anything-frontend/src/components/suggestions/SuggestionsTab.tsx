"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useAllRecommendations,
  useDeleteRecommendation,
  useUpdateRecommendation,
  useCreateRecommendation,
  useDeleteRecommendationsForList,
  useTransferRecommendations,
  type RecommendationFilters,
} from "@/hooks/useRecommendations";
import { useShoppingLists } from "@/hooks/useShoppingLists";
import { toast } from "sonner";
import { X, Pencil, Plus, Search, ChevronLeft, ChevronRight, Trash2, ArrowRightLeft } from "lucide-react";
import { useState, useMemo } from "react";
import { fuzzyRank } from "@/lib/fuzzy";

const PAGE_SIZE = 20;
const SHOPPING_LIST_TYPE = 1;

// Sentinel value for the list filter dropdown.
const LIST_FILTER_ALL = "all";

type SuggestionVisibility = "all" | "shown" | "hidden";

type Recommendation = {
  id?: number | null;
  name?: string | null;
  preferredUnit?: string | null;
  includeInSuggestions?: boolean | null;
  shoppingListId?: number | null;
};

type RecommendationRowProps = {
  rec: Recommendation;
  listLabel: string;
  editingId: number | null;
  editName: string;
  editPreferredUnit: string;
  editIncludeInSuggestions: boolean;
  onEditNameChange: (value: string) => void;
  onEditPreferredUnitChange: (value: string) => void;
  onEditIncludeInSuggestionsChange: (value: boolean) => void;
  onStartEdit: (rec: { id: number; name: string; preferredUnit?: string | null; includeInSuggestions?: boolean | null }) => void;
  onCancelEdit: () => void;
  onSaveEdit: (id: number) => void;
  onDelete: (id: number) => void;
  isDeletePending: boolean;
  isUpdatePending: boolean;
};

function RecommendationRow({
  rec,
  listLabel,
  editingId,
  editName,
  editPreferredUnit,
  editIncludeInSuggestions,
  onEditNameChange,
  onEditPreferredUnitChange,
  onEditIncludeInSuggestionsChange,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  isDeletePending,
  isUpdatePending,
}: RecommendationRowProps) {
  const isHidden = rec.includeInSuggestions === false;

  return (
    <li className="flex flex-col gap-2 p-3 border border-gray-200 dark:border-gray-700 rounded-md">
      {editingId === rec.id ? (
        <div className="flex flex-col gap-2">
          <input
            type="text"
            value={editName}
            onChange={(e) => onEditNameChange(e.target.value)}
            placeholder="Name"
            className="w-full px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
            autoFocus
          />
          <input
            type="text"
            value={editPreferredUnit}
            onChange={(e) => onEditPreferredUnitChange(e.target.value)}
            placeholder="Preferred unit (optional)"
            className="w-full px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
          />
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={editIncludeInSuggestions}
              onChange={(e) => onEditIncludeInSuggestionsChange(e.target.checked)}
              className="h-4 w-4 rounded border-gray-300 dark:border-gray-600"
            />
            Show in autocomplete suggestions
          </label>
          <div className="flex gap-2 justify-end">
            <Button size="sm" variant="outline" onClick={onCancelEdit}>Cancel</Button>
            <Button size="sm" onClick={() => onSaveEdit(rec.id!)} disabled={isUpdatePending}>Save</Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col min-w-0">
            <span className="text-sm text-gray-900 dark:text-white truncate">{rec.name}</span>
            {rec.preferredUnit && (
              <span className="text-xs text-gray-500 dark:text-gray-400">{rec.preferredUnit}</span>
            )}
            <span className="mt-1 inline-flex w-fit items-center rounded-full px-2 py-0.5 text-xs bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
              {listLabel}
            </span>
            {isHidden && (
              <span className="mt-1 inline-flex w-fit items-center rounded-full bg-gray-100 dark:bg-gray-700 px-2 py-0.5 text-xs text-gray-600 dark:text-gray-300">
                From recipe · not suggested
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onStartEdit({ id: rec.id!, name: rec.name ?? "", preferredUnit: rec.preferredUnit, includeInSuggestions: rec.includeInSuggestions })}
              aria-label="Edit suggestion"
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onDelete(rec.id!)}
              disabled={isDeletePending}
              aria-label="Delete suggestion"
              className="text-red-600 hover:text-red-700 dark:text-red-400"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

export function SuggestionsTab() {
  const [listFilter, setListFilter] = useState<string>(LIST_FILTER_ALL);
  const [visibilityFilter, setVisibilityFilter] = useState<SuggestionVisibility>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editPreferredUnit, setEditPreferredUnit] = useState("");
  const [editIncludeInSuggestions, setEditIncludeInSuggestions] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showClearDialog, setShowClearDialog] = useState(false);
  const [showMoveDialog, setShowMoveDialog] = useState(false);
  const [moveTarget, setMoveTarget] = useState<string>("");
  const [createName, setCreateName] = useState("");
  const [createPreferredUnit, setCreatePreferredUnit] = useState("");
  const [createListId, setCreateListId] = useState<number | null>(null);

  const selectedListId = /^\d+$/.test(listFilter) ? Number(listFilter) : undefined;

  const filters: RecommendationFilters = useMemo(
    () => ({
      shoppingListId: selectedListId,
      includeInSuggestions:
        visibilityFilter === "shown" ? true : visibilityFilter === "hidden" ? false : undefined,
    }),
    [selectedListId, visibilityFilter]
  );

  const { data: recs, isLoading } = useAllRecommendations(filters);
  const { data: allLists = [] } = useShoppingLists();
  const deleteRecommendation = useDeleteRecommendation();
  const updateRecommendation = useUpdateRecommendation();
  const createRecommendation = useCreateRecommendation();
  const deleteForList = useDeleteRecommendationsForList();
  const transferRecommendations = useTransferRecommendations();

  const shoppingLists = useMemo(
    () => allLists.filter((l) => l.type === SHOPPING_LIST_TYPE),
    [allLists]
  );
  const listNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const l of allLists) {
      if (l.id != null) map.set(l.id, l.name ?? `List #${l.id}`);
    }
    return map;
  }, [allLists]);

  const currentList = useMemo(() => recs ?? [], [recs]);

  const filteredList = useMemo(
    () => fuzzyRank(currentList, searchQuery, (r) => r.name ?? ""),
    [currentList, searchQuery]
  );

  const totalPages = Math.max(1, Math.ceil(filteredList.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedList = filteredList.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectedListName = selectedListId != null ? listNameById.get(selectedListId) : undefined;

  // Bulk actions (delete-all / move-all) operate on one list. "All lists" is not a
  // single list, so the actions stay visible but disabled — teaching that picking a list enables them.
  const hasScope = selectedListId != null;
  const scopeLabel = selectedListName ?? "this list";
  const isBulkPending = deleteForList.isPending || transferRecommendations.isPending;

  // Move destinations: every shopping list except the current one.
  const moveDestinations = useMemo(
    () =>
      shoppingLists
        .filter((l) => l.id != null && l.id !== selectedListId)
        .map((l) => ({ value: String(l.id), label: l.name ?? `List #${l.id}` })),
    [shoppingLists, selectedListId]
  );

  const listLabelFor = (rec: Recommendation): string =>
    rec.shoppingListId == null
      ? ""
      : listNameById.get(rec.shoppingListId) ?? `List #${rec.shoppingListId}`;

  // New suggestions go to the picked list; it defaults to the filtered list, else the first one.
  const effectiveCreateListId = createListId ?? selectedListId ?? shoppingLists[0]?.id ?? null;

  const handleStartEdit = ({ id, name, preferredUnit, includeInSuggestions }: { id: number; name: string; preferredUnit?: string | null; includeInSuggestions?: boolean | null }) => {
    setEditingId(id);
    setEditName(name);
    setEditPreferredUnit(preferredUnit ?? "");
    setEditIncludeInSuggestions(includeInSuggestions !== false);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
  };

  const handleSaveEdit = async (id: number) => {
    // Preserve the recommendation's list when editing other fields.
    const existing = currentList.find((r) => r.id === id);
    if (!editName.trim() || existing?.shoppingListId == null) return;
    try {
      await updateRecommendation.mutateAsync({
        id,
        name: editName.trim(),
        preferredUnit: editPreferredUnit.trim() || null,
        includeInSuggestions: editIncludeInSuggestions,
        shoppingListId: existing.shoppingListId,
      });
      setEditingId(null);
    } catch {
      toast.error("Failed to update suggestion.");
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await deleteRecommendation.mutateAsync(id);
    } catch {
      toast.error("Failed to delete suggestion.");
    }
  };

  const handleCreate = async () => {
    if (!createName.trim() || effectiveCreateListId == null) return;
    try {
      await createRecommendation.mutateAsync({
        name: createName.trim(),
        preferredUnit: createPreferredUnit.trim() || null,
        shoppingListId: effectiveCreateListId,
      });
      setCreateName("");
      setCreatePreferredUnit("");
      setCreateListId(null);
      setShowCreateForm(false);
    } catch {
      toast.error("Failed to create suggestion.");
    }
  };

  const handleCancelCreate = () => {
    setCreateName("");
    setCreatePreferredUnit("");
    setCreateListId(null);
    setShowCreateForm(false);
  };

  const handleDeleteScope = async () => {
    if (selectedListId == null) return;
    try {
      await deleteForList.mutateAsync(selectedListId);
      setShowClearDialog(false);
    } catch {
      toast.error("Failed to remove suggestions.");
    }
  };

  const openMoveDialog = () => {
    setMoveTarget(moveDestinations[0]?.value ?? "");
    setShowMoveDialog(true);
  };

  const handleMove = async () => {
    if (selectedListId == null || !moveTarget) return;
    const toShoppingListId = Number(moveTarget);
    const destLabel = listNameById.get(toShoppingListId) ?? "the list";
    try {
      const result = await transferRecommendations.mutateAsync({ fromShoppingListId: selectedListId, toShoppingListId });
      setShowMoveDialog(false);
      const moved = result?.moved ?? 0;
      const dropped = result?.dropped ?? 0;
      const droppedNote = dropped > 0 ? ` · ${dropped} duplicate${dropped === 1 ? "" : "s"} dropped` : "";
      toast.success(`Moved ${moved} suggestion${moved === 1 ? "" : "s"} to ${destLabel}${droppedNote}.`);
    } catch {
      toast.error("Failed to move suggestions.");
    }
  };

  const handleListFilterChange = (value: string) => {
    setListFilter(value);
    setCurrentPage(1);
    setEditingId(null);
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setCurrentPage(1);
  };

  const emptyMessage = searchQuery.trim()
    ? "No suggestions match your search."
    : "No suggestions yet.";

  return (
    <div>
      <div className="flex items-center justify-between mb-4 gap-2">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Suggestions appear as autocomplete options in shopping lists.
        </p>
        <Button
          size="sm"
          onClick={() => setShowCreateForm((v) => !v)}
          aria-label="Create suggestion"
          className="shrink-0"
        >
          <Plus className="h-4 w-4 sm:mr-1" />
          <span className="hidden sm:inline">New</span>
        </Button>
      </div>

      {showCreateForm && (
        <div className="mb-4 p-3 border border-blue-200 dark:border-blue-700 rounded-md bg-blue-50 dark:bg-blue-900/20 flex flex-col gap-2">
          <input
            type="text"
            value={createName}
            onChange={(e) => setCreateName(e.target.value)}
            placeholder="Name"
            className="w-full px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
            autoFocus
          />
          <input
            type="text"
            value={createPreferredUnit}
            onChange={(e) => setCreatePreferredUnit(e.target.value)}
            placeholder="Preferred unit (optional)"
            className="w-full px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
          />
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-gray-500 dark:text-gray-400">List</span>
            <select
              value={effectiveCreateListId ?? ""}
              onChange={(e) => setCreateListId(Number(e.target.value))}
              aria-label="List for new suggestion"
              className="w-full px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
            >
              {shoppingLists.map((l) => (
                <option key={l.id} value={String(l.id)}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-2 justify-end">
            <Button size="sm" variant="outline" onClick={handleCancelCreate}>Cancel</Button>
            <Button
              size="sm"
              onClick={handleCreate}
              disabled={!createName.trim() || effectiveCreateListId == null || createRecommendation.isPending}
              aria-label="Save new suggestion"
            >
              Save
            </Button>
          </div>
        </div>
      )}

      {/* Filter bar */}
      <div className="flex flex-col gap-3 mb-4">
        <div className="flex flex-col sm:flex-row gap-2">
          <label className="flex-1 flex flex-col gap-1">
            <span className="text-xs font-medium text-gray-500 dark:text-gray-400">List</span>
            <select
              value={listFilter}
              onChange={(e) => handleListFilterChange(e.target.value)}
              aria-label="Filter by list"
              className="w-full px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
            >
              <option value={LIST_FILTER_ALL}>All lists</option>
              {shoppingLists.map((l) => (
                <option key={l.id} value={String(l.id)}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-1 flex flex-col gap-1">
            <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Autocomplete</span>
            <select
              value={visibilityFilter}
              onChange={(e) => {
                setVisibilityFilter(e.target.value as SuggestionVisibility);
                setCurrentPage(1);
              }}
              aria-label="Filter by autocomplete visibility"
              className="w-full px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
            >
              <option value="all">All</option>
              <option value="shown">In autocomplete</option>
              <option value="hidden">Hidden</option>
            </select>
          </label>
        </div>
        {/* Bulk actions — always visible so they're discoverable; disabled
            (with a hint) until a single list is selected. */}
        <div className="rounded-md border border-gray-200 dark:border-gray-700 p-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {hasScope
              ? `Bulk actions for ${scopeLabel}`
              : "Select a list above to move or delete its suggestions in bulk."}
          </p>
          <div className="flex gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={openMoveDialog}
              disabled={!hasScope || isBulkPending || moveDestinations.length === 0}
              aria-label="Move all suggestions in this list to another list"
            >
              <ArrowRightLeft className="h-4 w-4 sm:mr-1" />
              <span className="hidden sm:inline">Move all to…</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowClearDialog(true)}
              disabled={!hasScope || isBulkPending}
              className="text-red-600 hover:text-red-700 dark:text-red-400"
              aria-label="Delete all suggestions in this list"
            >
              <Trash2 className="h-4 w-4 sm:mr-1" />
              <span className="hidden sm:inline">Clear list</span>
            </Button>
          </div>
        </div>
      </div>

      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => handleSearchChange(e.target.value)}
          placeholder="Search suggestions..."
          aria-label="Search suggestions"
          className="w-full pl-9 pr-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
        />
      </div>

      {isLoading ? (
        <p className="text-center text-gray-400 dark:text-gray-500 text-sm py-8">Loading...</p>
      ) : pagedList.length === 0 ? (
        <p className="text-center text-gray-400 dark:text-gray-500 text-sm py-8">{emptyMessage}</p>
      ) : (
        <ul className="space-y-2">
          {pagedList.map((rec) => (
            <RecommendationRow
              key={rec.id}
              rec={rec}
              listLabel={listLabelFor(rec)}
              editingId={editingId}
              editName={editName}
              editPreferredUnit={editPreferredUnit}
              editIncludeInSuggestions={editIncludeInSuggestions}
              onEditNameChange={setEditName}
              onEditPreferredUnitChange={setEditPreferredUnit}
              onEditIncludeInSuggestionsChange={setEditIncludeInSuggestions}
              onStartEdit={handleStartEdit}
              onCancelEdit={handleCancelEdit}
              onSaveEdit={handleSaveEdit}
              onDelete={handleDelete}
              isDeletePending={deleteRecommendation.isPending}
              isUpdatePending={updateRecommendation.isPending}
            />
          ))}
        </ul>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={safePage <= 1}
            aria-label="Previous page"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm text-gray-500 dark:text-gray-400">
            Page {safePage} of {totalPages}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={safePage >= totalPages}
            aria-label="Next page"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      <Dialog open={showClearDialog} onOpenChange={setShowClearDialog}>
        <DialogContent aria-describedby="clear-list-description">
          <DialogHeader>
            <DialogTitle>Remove all suggestions for this list?</DialogTitle>
          </DialogHeader>
          <p id="clear-list-description" className="text-sm text-gray-600 dark:text-gray-400">
            {`This removes every suggestion that belongs to “${scopeLabel}”.`}
          </p>
          <DialogFooter className="flex gap-2 sm:flex-row flex-col">
            <Button variant="outline" onClick={() => setShowClearDialog(false)} disabled={isBulkPending}>
              Cancel
            </Button>
            <Button
              onClick={handleDeleteScope}
              disabled={isBulkPending}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              Remove suggestions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showMoveDialog} onOpenChange={setShowMoveDialog}>
        <DialogContent aria-describedby="move-suggestions-description">
          <DialogHeader>
            <DialogTitle>Move all suggestions</DialogTitle>
          </DialogHeader>
          <p id="move-suggestions-description" className="text-sm text-gray-600 dark:text-gray-400">
            Move every suggestion currently in <span className="font-medium">{scopeLabel}</span> to another
            list. A suggestion whose name already exists in the destination is dropped.
          </p>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Destination</span>
            <select
              value={moveTarget}
              onChange={(e) => setMoveTarget(e.target.value)}
              aria-label="Move destination"
              className="w-full px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
            >
              {moveDestinations.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <DialogFooter className="flex gap-2 sm:flex-row flex-col">
            <Button variant="outline" onClick={() => setShowMoveDialog(false)} disabled={isBulkPending}>
              Cancel
            </Button>
            <Button onClick={handleMove} disabled={isBulkPending || !moveTarget}>
              Move suggestions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
