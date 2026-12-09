using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.Recipes.Commands;

/// <summary>Tags to add to, or remove from, one recipe.</summary>
public record RecipeTagChange(int RecipeId, IReadOnlyList<string> Tags);

public enum RecipeTagChangeMode
{
    Add,
    Remove,
}

/// <summary>
/// Outcome of a tag change. Invalid entries are reported rather than failing the
/// whole call, so one stale id doesn't cost the rest of the batch.
/// </summary>
public record ChangeRecipeTagsResult(
    int Updated,
    int Unchanged,
    IReadOnlyList<int> UnknownRecipeIds,
    IReadOnlyList<int> InvalidTagRecipeIds);

/// <summary>
/// Adds or removes individual tags on one or more of the household's recipes in
/// one save, for the MCP tagging tools. Tags match case-insensitively; an added
/// tag that matches an existing one takes the given spelling, so adding also
/// fixes casing. Other tags on the recipe are never touched.
/// </summary>
public record ChangeRecipeTagsCommand(IReadOnlyList<RecipeTagChange> Changes, RecipeTagChangeMode Mode)
    : IRequest<ChangeRecipeTagsResult>;

public class ChangeRecipeTagsHandler(
    IRepository<Recipe> recipeRepository,
    IRepository<RecipeTag> tagRepository,
    IHouseholdContext householdContext,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
    : IRequestHandler<ChangeRecipeTagsCommand, ChangeRecipeTagsResult>
{
    public const int MaxChanges = 500;
    public const int MaxTagNameLength = 50;

    public async Task<ChangeRecipeTagsResult> Handle(ChangeRecipeTagsCommand command, CancellationToken ct = default)
    {
        if (command.Changes.Count > MaxChanges)
            throw new ArgumentException($"At most {MaxChanges} changes per call.", nameof(command));

        // A recipe listed twice gets the union of its tags.
        var wanted = new Dictionary<int, List<string>>();
        foreach (var change in command.Changes)
        {
            if (!wanted.TryGetValue(change.RecipeId, out var list))
                wanted[change.RecipeId] = list = [];
            list.AddRange(NormalizeTags(change.Tags));
        }

        var ids = wanted.Keys.ToList();
        var validRecipeIds = (await recipeRepository.Query()
            .Where(r => ids.Contains(r.Id) && r.DeletedOn == null && r.HouseholdId == householdContext.HouseholdId)
            .Select(r => r.Id)
            .ToListAsync(ct)).ToHashSet();
        var unknownRecipeIds = ids.Where(id => !validRecipeIds.Contains(id)).Order().ToList();
        List<int> invalidTagRecipeIds = command.Mode == RecipeTagChangeMode.Add
            ? validRecipeIds.Where(id => wanted[id].Exists(t => t.Length > MaxTagNameLength)).Order().ToList()
            : [];

        var targetIds = validRecipeIds.Except(invalidTagRecipeIds).ToList();
        var existingTags = (await tagRepository.Query()
            .Where(t => targetIds.Contains(t.RecipeId) && t.DeletedOn == null)
            .ToListAsync(ct)).ToLookup(t => t.RecipeId);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var updated = 0;
        foreach (var recipeId in targetIds)
        {
            var changed = command.Mode == RecipeTagChangeMode.Add
                ? AddTags(recipeId, existingTags[recipeId].ToList(), wanted[recipeId], now)
                : RemoveTags(existingTags[recipeId], wanted[recipeId], now);
            if (changed)
                updated++;
        }

        if (updated > 0)
            await unitOfWork.SaveChanges(ct);

        return new ChangeRecipeTagsResult(updated, targetIds.Count - updated, unknownRecipeIds, invalidTagRecipeIds);
    }

    /// <summary>Adds the tags a recipe lacks and fixes the spelling of those it has; returns whether anything changed.</summary>
    private bool AddTags(int recipeId, List<RecipeTag> current, List<string> names, DateTime now)
    {
        var changed = false;
        foreach (var name in names.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            var match = current.Find(t => string.Equals(t.Name, name, StringComparison.OrdinalIgnoreCase));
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

        return changed;
    }

    /// <summary>Soft-deletes every spelling of the given tags; returns whether anything changed.</summary>
    private static bool RemoveTags(IEnumerable<RecipeTag> current, List<string> names, DateTime now)
    {
        var remove = new HashSet<string>(names, StringComparer.OrdinalIgnoreCase);
        var changed = false;
        foreach (var tag in current.Where(t => remove.Contains(t.Name)))
        {
            tag.DeletedOn = now;
            changed = true;
        }

        return changed;
    }

    private static IEnumerable<string> NormalizeTags(IEnumerable<string>? tags) =>
        (tags ?? [])
            .Where(t => !string.IsNullOrWhiteSpace(t))
            .Select(t => t.Trim());
}
