using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.Recipes.Queries;

/// <summary>One recipe as the tagging tools see it: enough to judge what it is, plus its current tags.</summary>
public record RecipeTagOverview(int Id, string Name, IReadOnlyList<string> Ingredients, IReadOnlyList<string> Tags);

/// <summary>
/// Every recipe in the household, alphabetically, with its ingredient names and
/// tags — the input the MCP tagging tools page through. Filtering happens after
/// loading on purpose: a household has hundreds of recipes, not millions, and the
/// tag filter has to match case-insensitively the same way the catalog groups.
/// </summary>
/// <param name="UntaggedOnly">Only recipes without any tag.</param>
/// <param name="Tag">Only recipes carrying this tag (case-insensitive).</param>
public record GetRecipeTagOverviewQuery(bool UntaggedOnly = false, string? Tag = null)
    : IRequest<List<RecipeTagOverview>>;

public class GetRecipeTagOverviewHandler(
    IRepository<Recipe> recipeRepository,
    IRepository<RecipeIngredient> ingredientRepository,
    IRepository<RecipeTag> tagRepository,
    IHouseholdContext householdContext)
    : IRequestHandler<GetRecipeTagOverviewQuery, List<RecipeTagOverview>>
{
    public async Task<List<RecipeTagOverview>> Handle(GetRecipeTagOverviewQuery query, CancellationToken ct = default)
    {
        var recipes = await recipeRepository.Query().AsNoTracking()
            .Where(r => r.DeletedOn == null && r.HouseholdId == householdContext.HouseholdId)
            .OrderBy(r => r.Name)
            .Select(r => new { r.Id, r.Name })
            .ToListAsync(ct);

        var recipeIds = recipes.Select(r => r.Id).ToList();

        var ingredients = await ingredientRepository.Query().AsNoTracking()
            .Where(i => recipeIds.Contains(i.RecipeId) && i.DeletedOn == null)
            .OrderBy(i => i.RecipeId)
            .ThenBy(i => i.SortOrder)
            .ThenBy(i => i.Name)
            .Select(i => new { i.RecipeId, i.Name })
            .ToListAsync(ct);

        var tags = await tagRepository.Query().AsNoTracking()
            .Where(t => recipeIds.Contains(t.RecipeId) && t.DeletedOn == null)
            .Select(t => new { t.RecipeId, t.Name })
            .ToListAsync(ct);

        var ingredientLookup = ingredients.ToLookup(i => i.RecipeId, i => i.Name);
        var tagLookup = tags.ToLookup(t => t.RecipeId, t => t.Name);

        var overview = recipes.Select(r => new RecipeTagOverview(
            r.Id,
            r.Name,
            ingredientLookup[r.Id].ToList(),
            NormalizeTags(tagLookup[r.Id])));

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
