using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.ShoppingLists.Queries;

public record GetShoppingListItemsQuery(int ShoppingListId) : IRequest<IResult>;

public class GetShoppingListItemsHandler(
    IRepository<ShoppingList> listRepository,
    IRepository<ShoppingListItem> itemRepository,
    IRepository<ShoppingListRecommendation> recommendationRepository,
    IRepository<SuggestionCategory> categoryRepository,
    IHouseholdContext householdContext) : IRequestHandler<GetShoppingListItemsQuery, IResult>
{
    public async Task<IResult> Handle(GetShoppingListItemsQuery query, CancellationToken ct = default)
    {
        var list = await listRepository.Query().AsNoTracking()
            .Where(l => l.Id == query.ShoppingListId && l.DeletedOn == null && l.HouseholdId == householdContext.HouseholdId)
            .FirstOrDefaultAsync(ct);
        if (list is null)
            return Results.NotFound("Shopping list not found.");

        List<ShoppingListItem> items;
        if (list.Type == ListType.General)
        {
            items = await itemRepository.Query().AsNoTracking()
                .Where(item => item.ShoppingListId == query.ShoppingListId && item.CompletedOn == null)
                .OrderBy(item => item.IsChecked)
                .ThenBy(item => item.SortOrder)
                .ThenBy(item => item.CreatedOn)
                .ToListAsync(ct);
        }
        else
        {
            var householdId = householdContext.HouseholdId;
            var listItems = await itemRepository.Query().AsNoTracking()
                .Where(item => item.ShoppingListId == query.ShoppingListId && item.CompletedOn == null)
                .ToListAsync(ct);

            // Resolve a single category per name in memory instead of joining: the unique index is
            // case-sensitive, so "Milk" and "milk" can both exist and a SQL join would duplicate the item row.
            var relevantRecs = await recommendationRepository.Query().AsNoTracking()
                .Where(r => r.HouseholdId == householdId
                            && r.CategoryId != null
                            && r.ShoppingListId == query.ShoppingListId)
                .Select(r => new { r.Id, r.Name, r.CategoryId })
                .ToListAsync(ct);

            var categorySortOrders = await categoryRepository.Query().AsNoTracking()
                .Where(c => c.DeletedOn == null && c.HouseholdId == householdId)
                .ToDictionaryAsync(c => c.Id, c => c.SortOrder, ct);

            var sortOrderByName = relevantRecs
                .GroupBy(r => r.Name.ToLower())
                .ToDictionary(
                    g => g.Key,
                    g =>
                    {
                        var best = g.OrderBy(r => r.Id).First();
                        return best.CategoryId is int categoryId && categorySortOrders.TryGetValue(categoryId, out var sortOrder)
                            ? (int?)sortOrder
                            : null;
                    });

            // Uncategorized items sort last, matching the previous SQL ordering (Postgres NULLS LAST).
            items = listItems
                .OrderBy(item => item.IsChecked)
                .ThenBy(item => sortOrderByName.TryGetValue(item.Name.ToLower(), out var sortOrder) && sortOrder.HasValue
                    ? sortOrder.Value
                    : int.MaxValue)
                .ThenBy(item => item.CreatedOn)
                .ToList();
        }

        return Results.Ok(items);
    }
}
