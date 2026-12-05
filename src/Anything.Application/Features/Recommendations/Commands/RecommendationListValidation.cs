using Anything.Core.Entities;
using Anything.Core.Repositories;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.Recommendations.Commands;

internal static class RecommendationListValidation
{
    /// <summary>
    /// Returns true when <paramref name="shoppingListId"/> is a live list owned by the household.
    /// </summary>
    internal static async Task<bool> ListBelongsToHousehold(
        IRepository<ShoppingList> listRepository,
        int shoppingListId,
        int householdId,
        CancellationToken ct)
    {
        return await listRepository.Query()
            .AnyAsync(l => l.Id == shoppingListId && l.DeletedOn == null && l.HouseholdId == householdId, ct);
    }
}
