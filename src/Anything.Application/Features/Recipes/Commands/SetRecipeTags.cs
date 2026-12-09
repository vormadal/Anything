using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.Recipes.Commands;

/// <summary>The tags to give one recipe.</summary>
public record RecipeTagAssignment(int RecipeId, IReadOnlyList<string> Tags);

/// <summary>
/// Outcome of a bulk tag assignment. Invalid entries are reported rather than
/// failing the whole batch, so one stale id doesn't cost the other 199 recipes.
/// </summary>
public record SetRecipeTagsResult(
    int Updated,
    int Unchanged,
    IReadOnlyList<int> UnknownRecipeIds,
    IReadOnlyList<int> InvalidTagRecipeIds);

/// <summary>
/// Tags many of the household's recipes in one save, for the MCP tagging tools.
/// With <paramref name="Replace"/> each recipe ends up with exactly the given
/// tags; without it the given tags are only added. Tags match case-insensitively,
/// and a matching tag takes the given spelling, so this also fixes casing.
/// Replaces the old name-keyed JSON import, which failed the whole file on one
/// unknown or duplicated recipe name.
/// </summary>
public record SetRecipeTagsCommand(IReadOnlyList<RecipeTagAssignment> Assignments, bool Replace)
    : IRequest<SetRecipeTagsResult>;

public class SetRecipeTagsHandler(
    IRepository<Recipe> recipeRepository,
    IRepository<RecipeTag> tagRepository,
    IHouseholdContext householdContext,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
    : IRequestHandler<SetRecipeTagsCommand, SetRecipeTagsResult>
{
    public const int MaxAssignments = 500;
    public const int MaxTagNameLength = 50;

    public async Task<SetRecipeTagsResult> Handle(SetRecipeTagsCommand command, CancellationToken ct = default)
    {
        if (command.Assignments.Count > MaxAssignments)
            throw new ArgumentException($"At most {MaxAssignments} assignments per call.", nameof(command));

        // Last assignment wins if a recipe id is repeated.
        var wanted = new Dictionary<int, List<string>>();
        foreach (var assignment in command.Assignments)
            wanted[assignment.RecipeId] = NormalizeTags(assignment.Tags);

        var ids = wanted.Keys.ToList();
        var validRecipeIds = (await recipeRepository.Query()
            .Where(r => ids.Contains(r.Id) && r.DeletedOn == null && r.HouseholdId == householdContext.HouseholdId)
            .Select(r => r.Id)
            .ToListAsync(ct)).ToHashSet();
        var unknownRecipeIds = ids.Where(id => !validRecipeIds.Contains(id)).Order().ToList();
        var invalidTagRecipeIds = validRecipeIds
            .Where(id => wanted[id].Exists(t => t.Length > MaxTagNameLength))
            .Order()
            .ToList();

        var targetIds = validRecipeIds.Except(invalidTagRecipeIds).ToList();
        var existingTags = (await tagRepository.Query()
            .Where(t => targetIds.Contains(t.RecipeId) && t.DeletedOn == null)
            .ToListAsync(ct)).ToLookup(t => t.RecipeId);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var updated = 0;
        foreach (var recipeId in targetIds)
        {
            if (ApplyTags(recipeId, existingTags[recipeId].ToList(), wanted[recipeId], command.Replace, now))
                updated++;
        }

        if (updated > 0)
            await unitOfWork.SaveChanges(ct);

        return new SetRecipeTagsResult(updated, targetIds.Count - updated, unknownRecipeIds, invalidTagRecipeIds);
    }

    /// <summary>Brings one recipe's tags in line with <paramref name="incoming"/>; returns whether anything changed.</summary>
    private bool ApplyTags(int recipeId, List<RecipeTag> current, List<string> incoming, bool replace, DateTime now)
    {
        var changed = false;
        var matched = new HashSet<RecipeTag>();
        foreach (var name in incoming)
        {
            var match = current.Find(t => string.Equals(t.Name, name, StringComparison.OrdinalIgnoreCase));
            if (match is not null)
                matched.Add(match);

            if (match is null)
            {
                tagRepository.Add(new RecipeTag { RecipeId = recipeId, Name = name, CreatedOn = now });
                changed = true;
            }
            else if (match.Name != name)
            {
                match.Name = name;
                changed = true;
            }
        }

        if (!replace)
            return changed;

        // Anything not matched goes, including a second spelling of a kept tag.
        foreach (var tag in current.Where(t => !matched.Contains(t)))
        {
            tag.DeletedOn = now;
            changed = true;
        }

        return changed;
    }

    private static List<string> NormalizeTags(IEnumerable<string>? tags) =>
        (tags ?? [])
            .Where(t => !string.IsNullOrWhiteSpace(t))
            .Select(t => t.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
}
