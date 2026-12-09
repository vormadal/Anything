using System.ComponentModel;
using System.Globalization;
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

/// <summary>Tags to add to or remove from one recipe, as sent by the agent.</summary>
public record RecipeTagsChange(
    [property: Description("Recipe id, from list_recipes.")] int RecipeId,
    [property: Description("Tag names, 1-50 characters each.")] List<string> Tags);

/// <summary>
/// MCP tools for tagging recipes. Reads give the agent the whole recipe (times,
/// servings, notes, ingredients, optionally steps) so it can judge what a dish
/// is; writes add or remove individual tags and never touch the recipe's other
/// tags. Tags have no table of their own — a tag is a name on a
/// <see cref="RecipeTag"/> row per recipe — so the tag catalog is the
/// household's distinct names, and renaming or deleting a tag means every recipe
/// carrying it. Same rules as <see cref="ShoppingCategoryTools"/>: mediator only,
/// manager check on writes, household name first in every result.
/// </summary>
[McpServerToolType]
public sealed class RecipeTagTools(
    IMediator mediator,
    IHouseholdContext householdContext,
    IRepository<Household> householdRepository)
{
    private const int DefaultPageSize = 20;
    private const int MaxPageSize = 100;
    private const int ListNotesLength = 400;
    private const string What = "recipe tags";
    private const string ChangeDescription = "The recipes and tags, one entry per recipe.";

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
    [Description("Lists the household's recipes alphabetically, a page at a time, each with its tags, cook time, servings, link, notes (shortened) and ingredients, and optionally its steps. Filter to untagged recipes or to one tag. Use get_recipe for one recipe in full.")]
    public async Task<string> ListRecipes(
        [Description("Only recipes without any tag. Default false.")] bool untaggedOnly = false,
        [Description("Only recipes carrying this tag (ignoring case).")] string? tag = null,
        [Description("Include the method steps. Default false; they make pages much longer.")] bool includeSteps = false,
        [Description("Page size, 1-100. Default 20.")] int limit = DefaultPageSize,
        [Description("Number of recipes to skip, for paging. Default 0.")] int offset = 0,
        CancellationToken ct = default)
    {
        var recipes = await mediator.Send(new GetRecipeOverviewQuery(untaggedOnly, tag, IncludeSteps: includeSteps), ct);
        var (skip, take) = McpToolSupport.Page(limit, offset, MaxPageSize);
        var page = recipes.Skip(skip).Take(take).ToList();

        var text = new StringBuilder(await Header(ct));
        text.AppendLine($"{recipes.Count} recipes in total; showing {page.Count} from offset {skip}.");
        foreach (var recipe in page)
            AppendRecipe(text, recipe, ListNotesLength);

        if (skip + page.Count < recipes.Count)
            text.AppendLine().AppendLine($"More available: call again with offset {skip + page.Count}.");
        return text.ToString();
    }

    [McpServerTool(Name = "get_recipe", Title = "Get recipe", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("Shows one recipe in full: tags, cook time, servings, link, notes, ingredients with amounts and steps.")]
    public async Task<string> GetRecipe(
        [Description("Recipe id, from list_recipes.")] int recipeId,
        CancellationToken ct = default)
    {
        var recipe = (await mediator.Send(new GetRecipeOverviewQuery(RecipeId: recipeId, IncludeSteps: true), ct))
            .FirstOrDefault() ?? throw new McpException($"Recipe {recipeId} not found.");

        var text = new StringBuilder(await Header(ct));
        AppendRecipe(text, recipe, notesLength: null);
        return text.ToString();
    }

    [McpServerTool(Name = "add_recipe_tags", Title = "Add recipe tags", Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("Adds tags to one or more recipes (up to 500 per call); the recipes' other tags are kept. A tag the recipe already has (ignoring case) is left alone, or takes your spelling if it differs. Unknown recipe ids and recipes with a tag over 50 characters are skipped and reported. Unless the user told you to go ahead, show them the proposed tags first.")]
    public Task<string> AddRecipeTags(
        [Description(ChangeDescription)] List<RecipeTagsChange> changes,
        CancellationToken ct = default) =>
        ChangeTags(changes, RecipeTagChangeMode.Add, ct);

    [McpServerTool(Name = "remove_recipe_tags", Title = "Remove recipe tags", Destructive = true, Idempotent = true, OpenWorld = false)]
    [Description("Removes tags (matching ignoring case) from one or more recipes (up to 500 per call); the recipes' other tags are kept. To remove a tag from every recipe, use delete_recipe_tag instead.")]
    public Task<string> RemoveRecipeTags(
        [Description(ChangeDescription)] List<RecipeTagsChange> changes,
        CancellationToken ct = default) =>
        ChangeTags(changes, RecipeTagChangeMode.Remove, ct);

    [McpServerTool(Name = "rename_recipe_tag", Title = "Rename recipe tag", Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("Renames a tag on every recipe that has it (matching ignoring case). Renaming onto an existing tag merges the two: a recipe that already has the new name just loses the old one. Also fixes casing, e.g. 'pasta' to 'Pasta'.")]
    public async Task<string> RenameRecipeTag(
        [Description("Current tag name, from list_recipe_tags.")] string name,
        [Description("New name, 1-50 characters.")] string newName,
        CancellationToken ct = default)
    {
        McpToolSupport.EnsureCanWrite(householdContext, What);

        var trimmed = newName.Trim();
        if (trimmed.Length is 0 or > ChangeRecipeTagsHandler.MaxTagNameLength)
            throw new McpException($"Tag name must be 1-{ChangeRecipeTagsHandler.MaxTagNameLength} characters.");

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

    private async Task<string> ChangeTags(List<RecipeTagsChange> changes, RecipeTagChangeMode mode, CancellationToken ct)
    {
        McpToolSupport.EnsureCanWrite(householdContext, What);

        if (changes.Count == 0)
            throw new McpException("No changes given.");
        if (changes.Count > ChangeRecipeTagsHandler.MaxChanges)
            throw new McpException($"At most {ChangeRecipeTagsHandler.MaxChanges} recipes per call; split the batch.");

        var result = await mediator.Send(new ChangeRecipeTagsCommand(
            changes.Select(c => new RecipeTagChange(c.RecipeId, c.Tags ?? [])).ToList(), mode), ct);

        var text = new StringBuilder(await Header(ct));
        text.AppendLine($"Recipes changed: {result.Updated}, already so: {result.Unchanged}");
        if (result.UnknownRecipeIds.Count > 0)
            text.AppendLine($"Skipped unknown recipe ids: {string.Join(", ", result.UnknownRecipeIds)}");
        if (result.InvalidTagRecipeIds.Count > 0)
            text.AppendLine($"Skipped recipes with a tag over {ChangeRecipeTagsHandler.MaxTagNameLength} characters: {string.Join(", ", result.InvalidTagRecipeIds)}");
        return text.ToString();
    }

    /// <summary>Writes one recipe as a short block; <paramref name="notesLength"/> null means full notes.</summary>
    private static void AppendRecipe(StringBuilder text, RecipeOverview recipe, int? notesLength)
    {
        text.AppendLine().AppendLine($"## Recipe {recipe.Id}: {recipe.Name}");
        text.AppendLine($"Tags: {(recipe.Tags.Count == 0 ? "none" : string.Join(", ", recipe.Tags))}");

        var facts = new List<string>();
        if (recipe.CookTimeMinutes is { } minutes)
            facts.Add($"cook time {minutes} min");
        if (recipe.Servings is { } servings)
            facts.Add($"makes {servings} {recipe.ServingsType.ToString().ToLowerInvariant()}");
        if (facts.Count > 0)
            text.AppendLine(string.Join(", ", facts));

        if (!string.IsNullOrWhiteSpace(recipe.Link))
            text.AppendLine($"Link: {recipe.Link}");
        if (!string.IsNullOrWhiteSpace(recipe.Notes))
            text.AppendLine($"Notes: {Shorten(recipe.Notes.Trim(), notesLength)}");

        if (recipe.Ingredients.Count > 0)
            text.AppendLine($"Ingredients: {FormatIngredients(recipe.Ingredients)}");

        for (var i = 0; i < recipe.Steps.Count; i++)
            text.AppendLine($"{i + 1}. {recipe.Steps[i]}");
    }

    /// <summary>"500 g chicken; 1 onion; Sauce: 2 tbsp curry paste; coconut milk" — a group name is written where it starts.</summary>
    private static string FormatIngredients(IReadOnlyList<RecipeOverviewIngredient> ingredients)
    {
        string? group = null;
        var parts = new List<string>();
        foreach (var ingredient in ingredients)
        {
            var quantity = string.Join(' ', new[]
            {
                ingredient.Amount?.ToString("0.##", CultureInfo.InvariantCulture),
                ingredient.Unit,
            }.Where(p => !string.IsNullOrWhiteSpace(p)));
            var part = quantity.Length == 0 ? ingredient.Name : $"{quantity} {ingredient.Name}";

            if (!string.IsNullOrWhiteSpace(ingredient.Group) && ingredient.Group != group)
                part = $"{ingredient.Group}: {part}";
            group = ingredient.Group;
            parts.Add(part);
        }

        return string.Join("; ", parts);
    }

    private static string Shorten(string value, int? maxLength) =>
        maxLength is { } max && value.Length > max ? $"{value[..max]}… (shortened; get_recipe has it all)" : value;

    private Task<string> Header(CancellationToken ct) =>
        McpToolSupport.Header(householdRepository, householdContext, ct);
}
