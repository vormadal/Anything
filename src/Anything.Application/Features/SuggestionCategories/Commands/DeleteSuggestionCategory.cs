using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.SuggestionCategories.Commands;

/// <summary>
/// Soft-deletes a category and clears it from every suggestion that had it, so those items
/// count as uncategorized again (the FK's SetNull only fires on a hard delete).
/// </summary>
public record DeleteSuggestionCategoryCommand(int Id) : IRequest<IResult>;

public class DeleteSuggestionCategoryHandler(
    IRepository<SuggestionCategory> repository,
    IRepository<ShoppingListRecommendation> recommendationRepository,
    IHouseholdContext householdContext,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
    : IRequestHandler<DeleteSuggestionCategoryCommand, IResult>
{
    public async Task<IResult> Handle(DeleteSuggestionCategoryCommand command, CancellationToken ct = default)
    {
        var householdId = householdContext.HouseholdId;
        var category = await repository.Query()
            .Where(c => c.Id == command.Id && c.DeletedOn == null && c.HouseholdId == householdId)
            .FirstOrDefaultAsync(ct);
        if (category is null)
            return Results.NotFound(SuggestionCategoryErrors.NotFound);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        category.DeletedOn = now;

        var recommendations = await recommendationRepository.Query()
            .Where(r => r.HouseholdId == householdId && r.CategoryId == category.Id)
            .ToListAsync(ct);
        foreach (var recommendation in recommendations)
        {
            recommendation.CategoryId = null;
            recommendation.ModifiedOn = now;
        }

        await unitOfWork.SaveChanges(ct);
        return Results.NoContent();
    }
}
