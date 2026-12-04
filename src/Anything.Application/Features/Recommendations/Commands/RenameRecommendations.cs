using Anything.Application.Realtime;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.Recommendations.Commands;

/// <summary>One recommendation's new name.</summary>
public record RecommendationRename(int RecommendationId, string Name);

/// <summary>A rename refused because another suggestion in the same scope already has the name.</summary>
public record RecommendationRenameConflict(int RecommendationId, string Name, int ExistingRecommendationId);

/// <summary>
/// Outcome of a bulk rename. Like <see cref="SetRecommendationCategoriesResult"/>,
/// bad entries are reported instead of failing the batch.
/// </summary>
public record RenameRecommendationsResult(
    int Renamed,
    int Unchanged,
    int ListItemsRenamed,
    IReadOnlyList<int> UnknownRecommendationIds,
    IReadOnlyList<int> InvalidNameIds,
    IReadOnlyList<RecommendationRenameConflict> Conflicts);

/// <summary>
/// Renames many of the household's recommendations in one save — the MCP cleanup
/// tool's write path (stripping notes, quantities and stray characters from names).
/// <para>
/// Shopping-list items are tied to recommendations <b>only by name</b>
/// (case-insensitive): that is how an item on a list finds its category, and how
/// <c>GetItemSuggestionsQuery</c> counts popularity. Renaming just the
/// recommendation would therefore unsort every item still carrying the old name and
/// reset its "usuals" history, so the matching items — open and completed — in the
/// recommendation's scope are renamed with it. A shared recommendation's scope is
/// every shopping list in the household except those that have their own
/// list-specific recommendation of the old name (that one still owns those items).
/// </para>
/// <para>
/// A name already held by another suggestion in the same scope (ignoring case) is a
/// conflict, even if that suggestion is renamed in the same batch: the unique index
/// is checked row by row, so a swap could fail mid-save. Conflicts are meant to be
/// resolved with <see cref="MergeRecommendationsCommand"/>.
/// </para>
/// </summary>
public record RenameRecommendationsCommand(IReadOnlyList<RecommendationRename> Renames)
    : IRequest<RenameRecommendationsResult>;

public class RenameRecommendationsHandler(
    IRepository<ShoppingListRecommendation> repository,
    IRepository<ShoppingList> listRepository,
    IRepository<ShoppingListItem> itemRepository,
    IHouseholdContext householdContext,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider,
    IRealtimeNotifier realtimeNotifier)
    : IRequestHandler<RenameRecommendationsCommand, RenameRecommendationsResult>
{
    public const int MaxRenames = 500;
    public const int MaxNameLength = 200;

    private sealed record AcceptedRename(ShoppingListRecommendation Recommendation, string OldName, string NewName);

    public async Task<RenameRecommendationsResult> Handle(RenameRecommendationsCommand command, CancellationToken ct = default)
    {
        if (command.Renames.Count > MaxRenames)
            throw new ArgumentException($"At most {MaxRenames} renames per call.", nameof(command));

        var householdId = householdContext.HouseholdId;

        // Last rename wins if an id is repeated.
        var wanted = new Dictionary<int, string>();
        foreach (var rename in command.Renames)
            wanted[rename.RecommendationId] = rename.Name.Trim();

        var invalidNameIds = wanted.Where(w => w.Value.Length is 0 or > MaxNameLength).Select(w => w.Key).Order().ToList();
        foreach (var id in invalidNameIds)
            wanted.Remove(id);

        var ids = wanted.Keys.ToList();
        var recommendations = await repository.Query()
            .Where(r => ids.Contains(r.Id) && r.HouseholdId == householdId)
            .OrderBy(r => r.Id)
            .ToListAsync(ct);
        var unknownIds = ids.Except(recommendations.Select(r => r.Id)).Order().ToList();

        var existing = await LoadPossibleConflicts(recommendations, wanted, ct);

        var accepted = new List<AcceptedRename>();
        var conflicts = new List<RecommendationRenameConflict>();
        var unchanged = 0;
        foreach (var recommendation in recommendations)
        {
            var newName = wanted[recommendation.Id];
            if (recommendation.Name == newName)
            {
                unchanged++;
                continue;
            }

            var key = ScopeKey(recommendation.ShoppingListId, newName);
            if (existing.TryGetValue(key, out var holderId) && holderId != recommendation.Id)
            {
                conflicts.Add(new RecommendationRenameConflict(recommendation.Id, newName, holderId));
                continue;
            }

            existing[key] = recommendation.Id;
            accepted.Add(new AcceptedRename(recommendation, recommendation.Name, newName));
        }

        if (accepted.Count == 0)
            return new RenameRecommendationsResult(0, unchanged, 0, unknownIds, invalidNameIds, conflicts);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        foreach (var rename in accepted)
        {
            rename.Recommendation.Name = rename.NewName;
            rename.Recommendation.ModifiedOn = now;
        }

        var touchedLists = await RenameListItems(accepted, now, ct);
        await unitOfWork.SaveChanges(ct);

        foreach (var listId in touchedLists.Keys.Order())
            await realtimeNotifier.Notify(SyncEvent.ShoppingListItems(listId), householdId, ct);

        return new RenameRecommendationsResult(
            accepted.Count, unchanged, touchedLists.Values.Sum(), unknownIds, invalidNameIds, conflicts);
    }

    /// <summary>
    /// Current holders of every requested name, keyed by scope + lower-cased name.
    /// The unique index is case-sensitive, but two suggestions differing only in case
    /// would be duplicates to a person, so they are treated as conflicts too.
    /// </summary>
    private async Task<Dictionary<string, int>> LoadPossibleConflicts(
        List<ShoppingListRecommendation> recommendations, Dictionary<int, string> wanted, CancellationToken ct)
    {
        var lowerNames = recommendations.Select(r => wanted[r.Id].ToLowerInvariant()).Distinct().ToList();
        var holders = await repository.Query().AsNoTracking()
            .Where(r => r.HouseholdId == householdContext.HouseholdId && lowerNames.Contains(r.Name.ToLower()))
            .Select(r => new { r.Id, r.ShoppingListId, r.Name })
            .ToListAsync(ct);

        var byKey = new Dictionary<string, int>();
        foreach (var holder in holders)
            byKey.TryAdd(ScopeKey(holder.ShoppingListId, holder.Name), holder.Id);
        return byKey;
    }

    /// <summary>Renames the items that resolve to each renamed suggestion; returns item counts per list.</summary>
    private async Task<Dictionary<int, int>> RenameListItems(List<AcceptedRename> accepted, DateTime now, CancellationToken ct)
    {
        var householdId = householdContext.HouseholdId;

        // Only a name change that isn't just a change of case can break the link.
        var relinking = accepted
            .Where(a => !string.Equals(a.OldName, a.NewName, StringComparison.OrdinalIgnoreCase))
            .ToList();
        if (relinking.Count == 0)
            return new Dictionary<int, int>();

        var shoppingListIds = await listRepository.Query().AsNoTracking()
            .Where(l => l.HouseholdId == householdId && l.Type == ListType.Shopping)
            .Select(l => l.Id)
            .ToListAsync(ct);

        var oldLowerNames = relinking.Select(a => a.OldName.ToLowerInvariant()).Distinct().ToList();

        // List-specific suggestions of an old name keep their items away from a shared
        // rename — unless they are being renamed away in this batch as well.
        var renamedIds = relinking.Select(a => a.Recommendation.Id).ToHashSet();
        var listOwners = (await repository.Query().AsNoTracking()
                .Where(r => r.HouseholdId == householdId
                    && r.ShoppingListId != null
                    && oldLowerNames.Contains(r.Name.ToLower()))
                .Select(r => new { r.Id, r.ShoppingListId, r.Name })
                .ToListAsync(ct))
            .Where(r => !renamedIds.Contains(r.Id))
            .Select(r => ScopeKey(r.ShoppingListId, r.Name))
            .ToHashSet();

        var newNameByItemKey = new Dictionary<string, string>();
        foreach (var rename in relinking)
        {
            IEnumerable<int> listIds = rename.Recommendation.ShoppingListId is int listId
                ? [listId]
                : shoppingListIds.Where(id => !listOwners.Contains(ScopeKey(id, rename.OldName)));
            foreach (var id in listIds)
                newNameByItemKey[ScopeKey(id, rename.OldName)] = rename.NewName;
        }

        var items = await itemRepository.Query()
            .Where(i => shoppingListIds.Contains(i.ShoppingListId) && oldLowerNames.Contains(i.Name.ToLower()))
            .ToListAsync(ct);

        var countsByList = new Dictionary<int, int>();
        foreach (var item in items)
        {
            if (!newNameByItemKey.TryGetValue(ScopeKey(item.ShoppingListId, item.Name), out var newName))
                continue;
            item.Name = newName;
            item.ModifiedOn = now;
            countsByList[item.ShoppingListId] = countsByList.GetValueOrDefault(item.ShoppingListId) + 1;
        }
        return countsByList;
    }

    private static string ScopeKey(int? shoppingListId, string name) =>
        $"{shoppingListId?.ToString() ?? "shared"}|{name.ToLowerInvariant()}";
}
