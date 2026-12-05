using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.Recommendations.Commands;

/// <summary>One recommendation's new category; <c>null</c> clears it.</summary>
public record RecommendationCategoryAssignment(int RecommendationId, int? CategoryId);

/// <summary>
/// Outcome of a bulk category assignment. Invalid entries are reported rather
/// than failing the whole batch, so a caller that sent 200 assignments with one
/// stale id doesn't have to work out which one and resend the other 199.
/// </summary>
public record SetRecommendationCategoriesResult(
    int Updated,
    int Unchanged,
    IReadOnlyList<int> UnknownRecommendationIds,
    IReadOnlyList<int> UnknownCategoryIds);

/// <summary>
/// Assigns categories to many of the household's recommendations in one save.
/// Exists for the MCP categorization tools, where an agent classifies a batch at
/// a time; the single-item <see cref="UpdateRecommendationCommand"/> would be one
/// round trip — and one full-object overwrite — per item.
/// </summary>
public record SetRecommendationCategoriesCommand(IReadOnlyList<RecommendationCategoryAssignment> Assignments)
    : IRequest<SetRecommendationCategoriesResult>;

public class SetRecommendationCategoriesHandler(
    IRepository<ShoppingListRecommendation> repository,
    IRepository<SuggestionCategory> categoryRepository,
    IHouseholdContext householdContext,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
    : IRequestHandler<SetRecommendationCategoriesCommand, SetRecommendationCategoriesResult>
{
    public const int MaxAssignments = 500;

    public async Task<SetRecommendationCategoriesResult> Handle(SetRecommendationCategoriesCommand command, CancellationToken ct = default)
    {
        if (command.Assignments.Count > MaxAssignments)
            throw new ArgumentException($"At most {MaxAssignments} assignments per call.", nameof(command));

        // Last assignment wins if an id is repeated.
        var wanted = new Dictionary<int, int?>();
        foreach (var assignment in command.Assignments)
            wanted[assignment.RecommendationId] = assignment.CategoryId;

        var requestedCategoryIds = wanted.Values.Where(id => id.HasValue).Select(id => id!.Value).Distinct().ToList();
        var validCategoryIds = (await categoryRepository.Query()
            .Where(c => requestedCategoryIds.Contains(c.Id)
                && c.DeletedOn == null
                && c.HouseholdId == householdContext.HouseholdId)
            .Select(c => c.Id)
            .ToListAsync(ct)).ToHashSet();
        var unknownCategoryIds = requestedCategoryIds.Where(id => !validCategoryIds.Contains(id)).Order().ToList();

        var ids = wanted.Keys.ToList();
        var recommendations = await repository.Query()
            .Where(r => ids.Contains(r.Id) && r.HouseholdId == householdContext.HouseholdId)
            .ToListAsync(ct);
        var unknownRecommendationIds = ids.Except(recommendations.Select(r => r.Id)).Order().ToList();

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var updated = 0;
        var unchanged = 0;
        foreach (var recommendation in recommendations)
        {
            var categoryId = wanted[recommendation.Id];
            if (categoryId.HasValue && !validCategoryIds.Contains(categoryId.Value))
                continue;

            if (recommendation.CategoryId == categoryId)
            {
                unchanged++;
                continue;
            }

            recommendation.CategoryId = categoryId;
            recommendation.ModifiedOn = now;
            updated++;
        }

        if (updated > 0)
            await unitOfWork.SaveChanges(ct);

        return new SetRecommendationCategoriesResult(updated, unchanged, unknownRecommendationIds, unknownCategoryIds);
    }
}
