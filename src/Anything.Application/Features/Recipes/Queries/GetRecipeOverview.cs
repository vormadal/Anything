using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.Recipes.Queries;

public record RecipeOverviewIngredient(string Name, decimal? Amount, string? Unit, string? Group);

/// <summary>
/// One recipe with everything that says what kind of dish it is — the input the
/// MCP tagging tools give the agent so it can suggest good tags.
/// </summary>
public record RecipeOverview(
    int Id,
    string Name,
    string? Link,
    string? Notes,
    int? CookTimeMinutes,
    int? Servings,
    ServingsType ServingsType,
    IReadOnlyList<RecipeOverviewIngredient> Ingredients,
    IReadOnlyList<string> Steps,
    IReadOnlyList<string> Tags);

/// <summary>
/// The household's recipes, alphabetically, with ingredients, tags and
/// (optionally) steps. Tag filters run after loading on purpose: a household has
/// hundreds of recipes, not millions, and they must match case-insensitively the
/// same way the tag catalog groups.
/// </summary>
/// <param name="UntaggedOnly">Only recipes without any tag.</param>
/// <param name="Tag">Only recipes carrying this tag (case-insensitive).</param>
/// <param name="RecipeId">Only this recipe.</param>
/// <param name="IncludeSteps">Load the method steps too (they are the bulk of a recipe).</param>
public record GetRecipeOverviewQuery(
    bool UntaggedOnly = false,
    string? Tag = null,
    int? RecipeId = null,
    bool IncludeSteps = false)
    : IRequest<List<RecipeOverview>>;

public class GetRecipeOverviewHandler(
    IRepository<Recipe> recipeRepository,
    IRepository<RecipeIngredient> ingredientRepository,
    IRepository<RecipeStep> stepRepository,
    IRepository<RecipeTag> tagRepository,
    IHouseholdContext householdContext)
    : IRequestHandler<GetRecipeOverviewQuery, List<RecipeOverview>>
{
    public async Task<List<RecipeOverview>> Handle(GetRecipeOverviewQuery query, CancellationToken ct = default)
    {
        var recipeQuery = recipeRepository.Query().AsNoTracking()
            .Where(r => r.DeletedOn == null && r.HouseholdId == householdContext.HouseholdId);
        if (query.RecipeId.HasValue)
            recipeQuery = recipeQuery.Where(r => r.Id == query.RecipeId.Value);
        var recipes = await recipeQuery.OrderBy(r => r.Name).ToListAsync(ct);

        var recipeIds = recipes.Select(r => r.Id).ToList();

        var ingredients = (await ingredientRepository.Query().AsNoTracking()
            .Where(i => recipeIds.Contains(i.RecipeId) && i.DeletedOn == null)
            .OrderBy(i => i.SortOrder)
            .ThenBy(i => i.Name)
            .ToListAsync(ct))
            .ToLookup(i => i.RecipeId, i => new RecipeOverviewIngredient(i.Name, i.Amount, i.Unit, i.Group));

        var steps = query.IncludeSteps
            ? (await stepRepository.Query().AsNoTracking()
                .Where(s => recipeIds.Contains(s.RecipeId) && s.DeletedOn == null)
                .OrderBy(s => s.Order)
                .Select(s => new { s.RecipeId, s.Text })
                .ToListAsync(ct)).ToLookup(s => s.RecipeId, s => s.Text)
            : null;

        var tags = (await tagRepository.Query().AsNoTracking()
            .Where(t => recipeIds.Contains(t.RecipeId) && t.DeletedOn == null)
            .Select(t => new { t.RecipeId, t.Name })
            .ToListAsync(ct))
            .ToLookup(t => t.RecipeId, t => t.Name);

        var overview = recipes.Select(r => new RecipeOverview(
            r.Id,
            r.Name,
            r.Link,
            r.Notes,
            r.CookTimeMinutes,
            r.Servings,
            r.ServingsType,
            ingredients[r.Id].ToList(),
            steps?[r.Id].ToList() ?? [],
            NormalizeTags(tags[r.Id])));

        if (query.UntaggedOnly)
            overview = overview.Where(r => r.Tags.Count == 0);
        if (!string.IsNullOrWhiteSpace(query.Tag))
        {
            var tag = query.Tag.Trim();
            overview = overview.Where(r => r.Tags.Contains(tag, StringComparer.OrdinalIgnoreCase));
        }

        return overview.ToList();
    }

    /// <summary>Drops case-only duplicates and sorts, so the agent sees each tag once per recipe.</summary>
    private static List<string> NormalizeTags(IEnumerable<string> tags) =>
        tags.GroupBy(t => t, StringComparer.OrdinalIgnoreCase)
            .Select(group => group.OrderBy(t => t, StringComparer.Ordinal).First())
            .OrderBy(t => t, StringComparer.OrdinalIgnoreCase)
            .ThenBy(t => t, StringComparer.Ordinal)
            .ToList();
}
