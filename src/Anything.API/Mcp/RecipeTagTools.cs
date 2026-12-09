using System.ComponentModel;
using System.Text;
using Anything.Application.Features.Recipes.Commands;
using Anything.Application.Features.Recipes.Queries;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using ModelContextProtocol;
using ModelContextProtocol.Server;

namespace Anything.API.Mcp;

/// <summary>One recipe's tags, as sent by the agent.</summary>
public record RecipeTagsAssignment(
    [property: Description("Recipe id, from list_recipes.")] int RecipeId,
    [property: Description("Tag names, 1-50 characters each.")] List<string> Tags);

/// <summary>
/// MCP tools for tagging recipes, replacing the old JSON export/import round trip.
/// Tags have no table of their own — a tag is a name on a <see cref="RecipeTag"/>
/// row per recipe — so "the tag catalog" is the household's distinct names, and
/// renaming or deleting a tag means every recipe carrying it. Same rules as
/// <see cref="ShoppingCategoryTools"/>: mediator only, manager check on writes,
/// household name first in every result.
/// </summary>
[McpServerToolType]
public sealed class RecipeTagTools(
    IMediator mediator,
    IHouseholdContext householdContext,
    IRepository<Household> householdRepository)
{
    private const int DefaultPageSize = 50;
    private const int MaxPageSize = 200;
    private const string What = "recipe tags";
    private const string None = "-";

    [McpServerTool(Name = "list_recipe_tags", Title = "List recipe tags", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("Lists the household's recipe tags alphabetically with how many recipes carry each. Reuse these when tagging; tags match ignoring case.")]
    public async Task<string> ListRecipeTags(CancellationToken ct)
    {
        var tags = await mediator.Send(new GetRecipeTagCatalogQuery(), ct);

        var text = new StringBuilder(await Header(ct));
        if (tags.Count == 0)
        {
            text.AppendLine("No recipe tags yet.");
            return text.ToString();
        }

        text.AppendLine("tag | recipes");
        foreach (var tag in tags)
            text.AppendLine($"{tag.Name} | {tag.Count}");
        return text.ToString();
    }

    [McpServerTool(Name = "list_recipes", Title = "List recipes", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("Lists the household's recipes alphabetically with their current tags and ingredients, a page at a time. Filter to untagged recipes or to one tag.")]
    public async Task<string> ListRecipes(
        [Description("Only recipes without any tag. Default false.")] bool untaggedOnly = false,
        [Description("Only recipes carrying this tag (ignoring case).")] string? tag = null,
        [Description("Include ingredient names, which help judge what a recipe is. Default true.")] bool includeIngredients = true,
        [Description("Page size, 1-200. Default 50.")] int limit = DefaultPageSize,
        [Description("Number of recipes to skip, for paging. Default 0.")] int offset = 0,
        CancellationToken ct = default)
    {
        var recipes = await mediator.Send(new GetRecipeTagOverviewQuery(untaggedOnly, tag), ct);
        var (skip, take) = McpToolSupport.Page(limit, offset, MaxPageSize);
        var page = recipes.Skip(skip).Take(take).ToList();

        var text = new StringBuilder(await Header(ct));
        text.AppendLine($"{recipes.Count} recipes in total; showing {page.Count} from offset {skip}.");
        if (page.Count == 0)
            return text.ToString();

        text.AppendLine(includeIngredients ? "id | name | tags | ingredients" : "id | name | tags");
        foreach (var recipe in page)
        {
            var line = $"{recipe.Id} | {recipe.Name} | {JoinOrNone(recipe.Tags)}";
            text.AppendLine(includeIngredients ? $"{line} | {JoinOrNone(recipe.Ingredients)}" : line);
        }

        if (skip + page.Count < recipes.Count)
            text.AppendLine($"More available: call again with offset {skip + page.Count}.");
        return text.ToString();
    }

    [McpServerTool(Name = "set_recipe_tags", Title = "Set recipe tags", Destructive = true, Idempotent = true, OpenWorld = false)]
    [Description("Tags many recipes at once (up to 500 per call). With replace=false (the default) the given tags are added and existing ones kept. With replace=true each recipe ends up with exactly the given tags, so tags you leave out are removed. A tag matching an existing one ignoring case takes your spelling. Unknown recipe ids and recipes with a tag over 50 characters are skipped and reported. Unless the user told you to go ahead, show them the proposed tags before calling this.")]
    public async Task<string> SetRecipeTags(
        [Description("The recipes and their tags.")] List<RecipeTagsAssignment> assignments,
        [Description("true: replace each recipe's tags with the given list. false: only add. Default false.")] bool replace = false,
        CancellationToken ct = default)
    {
        McpToolSupport.EnsureCanWrite(householdContext, What);

        if (assignments.Count == 0)
            throw new McpException("No assignments given.");
        if (assignments.Count > SetRecipeTagsHandler.MaxAssignments)
            throw new McpException($"At most {SetRecipeTagsHandler.MaxAssignments} assignments per call; split the batch.");

        var result = await mediator.Send(new SetRecipeTagsCommand(
            assignments.Select(a => new RecipeTagAssignment(a.RecipeId, a.Tags ?? [])).ToList(), replace), ct);

        var text = new StringBuilder(await Header(ct));
        text.AppendLine($"Recipes changed: {result.Updated}, already so: {result.Unchanged}");
        if (result.UnknownRecipeIds.Count > 0)
            text.AppendLine($"Skipped unknown recipe ids: {string.Join(", ", result.UnknownRecipeIds)}");
        if (result.InvalidTagRecipeIds.Count > 0)
            text.AppendLine($"Skipped recipes with a tag over {SetRecipeTagsHandler.MaxTagNameLength} characters: {string.Join(", ", result.InvalidTagRecipeIds)}");
        return text.ToString();
    }

    [McpServerTool(Name = "rename_recipe_tag", Title = "Rename recipe tag", Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("Renames a tag on every recipe that has it (matching ignoring case). Renaming onto an existing tag merges the two: a recipe that already has the new name just loses the old one. Also fixes casing, e.g. 'pasta' to 'Pasta'.")]
    public async Task<string> RenameRecipeTag(
        [Description("Current tag name, from list_recipe_tags.")] string name,
        [Description("New name, 1-50 characters.")] string newName,
        CancellationToken ct = default)
    {
        McpToolSupport.EnsureCanWrite(householdContext, What);

        var trimmed = newName.Trim();
        if (trimmed.Length is 0 or > SetRecipeTagsHandler.MaxTagNameLength)
            throw new McpException($"Tag name must be 1-{SetRecipeTagsHandler.MaxTagNameLength} characters.");

        McpToolSupport.ThrowIfFailed(
            await mediator.Send(new RenameRecipeTagCommand(name.Trim(), trimmed), ct), "The tag could not be renamed.");
        return $"{await Header(ct)}Renamed tag '{name.Trim()}' to '{trimmed}'.";
    }

    [McpServerTool(Name = "delete_recipe_tag", Title = "Delete recipe tag", Destructive = true, Idempotent = true, OpenWorld = false)]
    [Description("Removes a tag from every recipe that has it (matching ignoring case). The recipes themselves stay. Always confirm with the user first.")]
    public async Task<string> DeleteRecipeTag(
        [Description("Tag name, from list_recipe_tags.")] string name,
        CancellationToken ct = default)
    {
        McpToolSupport.EnsureCanWrite(householdContext, What);

        McpToolSupport.ThrowIfFailed(
            await mediator.Send(new DeleteRecipeTagByNameCommand(name.Trim()), ct), "The tag could not be deleted.");
        return $"{await Header(ct)}Removed tag '{name.Trim()}' from all recipes.";
    }

    private static string JoinOrNone(IReadOnlyList<string> values) =>
        values.Count == 0 ? None : string.Join(", ", values);

    private Task<string> Header(CancellationToken ct) =>
        McpToolSupport.Header(householdRepository, householdContext, ct);
}
