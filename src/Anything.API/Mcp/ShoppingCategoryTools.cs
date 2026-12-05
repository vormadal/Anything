using System.ComponentModel;
using System.Text;
using Anything.Application.Features.Recommendations.Commands;
using Anything.Application.Features.Recommendations.Queries;
using Anything.Application.Features.SuggestionCategories.Commands;
using Anything.Application.Features.SuggestionCategories.Queries;
using Anything.Core.Constants;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using ModelContextProtocol;
using ModelContextProtocol.Server;

namespace Anything.API.Mcp;

/// <summary>One item's new category, as sent by the agent.</summary>
public record ItemCategoryAssignment(
    [property: Description("Item id, from list_uncategorized_items or list_items.")] int ItemId,
    [property: Description("Category id, from list_categories. Null removes the item's category.")] int? CategoryId);

/// <summary>One item's new name, as sent by the agent.</summary>
public record ItemRename(
    [property: Description("Item id, from list_all_items or another list tool.")] int ItemId,
    [property: Description("The cleaned-up name, 1-200 characters.")] string Name);

/// <summary>
/// MCP tools for categorizing shopping-list suggestions ("items" to the agent —
/// <see cref="ShoppingListRecommendation"/> in the code). Thin: every read and
/// write goes through the same mediator handlers as the HTTP API, scoped by the
/// <see cref="IHouseholdContext"/> that <c>HouseholdMiddleware</c> filled from the
/// token's household claim. That only works because the transport is stateless,
/// which makes the SDK invoke tools on the request's own service scope.
/// <para>
/// Every result starts with the household's name, so which household is being
/// changed is visible in each tool call Claude shows, not only at the start.
/// </para>
/// </summary>
[McpServerToolType]
public sealed class ShoppingCategoryTools(
    IMediator mediator,
    IHouseholdContext householdContext,
    IRepository<Household> householdRepository)
{
    private const int DefaultPageSize = 100;
    private const int MaxPageSize = 300;
    private const string NoUnit = "-";

    [McpServerTool(Name = "get_household", Title = "Current household", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("Shows which household this connection works on, your role in it, and how many shopping items are still uncategorized. Call this first and tell the user which household you are working on.")]
    public async Task<string> GetHousehold(CancellationToken ct)
    {
        var categories = await mediator.Send(new GetSuggestionCategoriesQuery(), ct);
        var items = await mediator.Send(new GetAllRecommendationsQuery(), ct);
        var uncategorized = items.Count(i => i.CategoryId == null);

        var text = new StringBuilder(await Header(ct));
        text.AppendLine($"Your role: {householdContext.Role ?? "unknown"}{(CanWrite() ? "" : " (read-only: only owners and admins can change categories)")}");
        text.AppendLine($"Categories: {categories.Count}");
        text.AppendLine($"Shopping items: {items.Count}, of which uncategorized: {uncategorized}");
        return text.ToString();
    }

    [McpServerTool(Name = "list_categories", Title = "List categories", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("Lists the household's shopping categories in display order, with how many items each holds. Use these ids when assigning categories.")]
    public async Task<string> ListCategories(CancellationToken ct)
    {
        var categories = await mediator.Send(new GetSuggestionCategoriesQuery(), ct);
        var items = await mediator.Send(new GetAllRecommendationsQuery(), ct);
        var counts = items.Where(i => i.CategoryId != null)
            .GroupBy(i => i.CategoryId!.Value)
            .ToDictionary(g => g.Key, g => g.Count());

        var text = new StringBuilder(await Header(ct));
        if (categories.Count == 0)
        {
            text.AppendLine("No categories yet. Use create_category to add some.");
            return text.ToString();
        }

        text.AppendLine("id | name | items");
        foreach (var category in categories)
            text.AppendLine($"{category.Id} | {category.Name} | {counts.GetValueOrDefault(category.Id)}");
        return text.ToString();
    }

    [McpServerTool(Name = "list_uncategorized_items", Title = "List uncategorized items", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("Lists shopping items that have no category yet, alphabetically, a page at a time. Items marked 'hidden' were added from recipes and don't appear as suggestions, but their category still decides where they sort on a list.")]
    public async Task<string> ListUncategorizedItems(
        [Description("Page size, 1-300. Default 100.")] int limit = DefaultPageSize,
        [Description("Number of items to skip, for paging. Default 0.")] int offset = 0,
        CancellationToken ct = default)
    {
        var items = await mediator.Send(new GetAllRecommendationsQuery(Uncategorized: true), ct);
        return await FormatItemPage(items, limit, offset, "uncategorized items", ct);
    }

    [McpServerTool(Name = "list_items", Title = "List items in a category", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("Lists the shopping items currently in one category, alphabetically, a page at a time. Use it to review or fix earlier categorization.")]
    public async Task<string> ListItems(
        [Description("Category id, from list_categories.")] int categoryId,
        [Description("Page size, 1-300. Default 100.")] int limit = DefaultPageSize,
        [Description("Number of items to skip, for paging. Default 0.")] int offset = 0,
        CancellationToken ct = default)
    {
        var items = await mediator.Send(new GetAllRecommendationsQuery(CategoryId: categoryId), ct);
        return await FormatItemPage(items, limit, offset, $"items in category {categoryId}", ct);
    }

    [McpServerTool(Name = "list_all_items", Title = "List all items", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("Lists every shopping item, categorized or not, alphabetically, a page at a time. Use it to review names for cleanup.")]
    public async Task<string> ListAllItems(
        [Description("Page size, 1-300. Default 100.")] int limit = DefaultPageSize,
        [Description("Number of items to skip, for paging. Default 0.")] int offset = 0,
        CancellationToken ct = default)
    {
        var items = await mediator.Send(new GetAllRecommendationsQuery(), ct);
        return await FormatItemPage(items, limit, offset, "items", ct);
    }

    [McpServerTool(Name = "create_category", Title = "Create category", Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("Creates a shopping category, added at the end of the display order. If a category with the same name already exists (ignoring case), returns that one instead. Prefer the existing categories; only create one when no existing category fits several items.")]
    public async Task<string> CreateCategory(
        [Description("Category name, e.g. 'Dairy'. 1-100 characters.")] string name,
        CancellationToken ct = default)
    {
        EnsureCanWrite();

        var trimmed = name.Trim();
        if (trimmed.Length is 0 or > 100)
            throw new McpException("Category name must be 1-100 characters.");

        var header = await Header(ct);
        var existing = (await mediator.Send(new GetSuggestionCategoriesQuery(), ct))
            .FirstOrDefault(c => string.Equals(c.Name, trimmed, StringComparison.OrdinalIgnoreCase));
        if (existing is not null)
            return $"{header}Category already exists: {existing.Id} | {existing.Name}";

        await mediator.Send(new CreateSuggestionCategoryCommand(trimmed), ct);
        var created = (await mediator.Send(new GetSuggestionCategoriesQuery(), ct))
            .Where(c => c.Name == trimmed)
            .MaxBy(c => c.Id)
            ?? throw new McpException("The category was not created.");

        return $"{header}Created category: {created.Id} | {created.Name}";
    }

    [McpServerTool(Name = "rename_category", Title = "Rename category", Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("Renames a shopping category. Its items keep it.")]
    public async Task<string> RenameCategory(
        [Description("Category id, from list_categories.")] int categoryId,
        [Description("New name, 1-100 characters.")] string name,
        CancellationToken ct = default)
    {
        EnsureCanWrite();

        var trimmed = name.Trim();
        if (trimmed.Length is 0 or > 100)
            throw new McpException("Category name must be 1-100 characters.");

        var clash = (await mediator.Send(new GetSuggestionCategoriesQuery(), ct))
            .FirstOrDefault(c => c.Id != categoryId && string.Equals(c.Name, trimmed, StringComparison.OrdinalIgnoreCase));
        if (clash is not null)
            throw new McpException($"Category {clash.Id} is already called '{clash.Name}'.");

        ThrowIfFailed(await mediator.Send(new UpdateSuggestionCategoryCommand(categoryId, trimmed), ct), "The category could not be renamed.");
        return $"{await Header(ct)}Renamed category {categoryId} to '{trimmed}'.";
    }

    [McpServerTool(Name = "delete_category", Title = "Delete category", Destructive = true, Idempotent = true, OpenWorld = false)]
    [Description("Deletes a shopping category. Its items become uncategorized. Always confirm with the user first.")]
    public async Task<string> DeleteCategory(
        [Description("Category id, from list_categories.")] int categoryId,
        CancellationToken ct = default)
    {
        EnsureCanWrite();

        ThrowIfFailed(await mediator.Send(new DeleteSuggestionCategoryCommand(categoryId), ct), "The category could not be deleted.");
        return $"{await Header(ct)}Deleted category {categoryId}; its items are now uncategorized.";
    }

    [McpServerTool(Name = "reorder_categories", Title = "Reorder categories", Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("Sets the display order of the shopping categories, which is the order sections appear in on a shopping list (e.g. the walking order through the store). Pass every category id from list_categories, in the new order.")]
    public async Task<string> ReorderCategories(
        [Description("All category ids, first section first.")] List<int> categoryIds,
        CancellationToken ct = default)
    {
        EnsureCanWrite();

        var existing = (await mediator.Send(new GetSuggestionCategoriesQuery(), ct)).Select(c => c.Id).ToHashSet();
        var given = categoryIds.ToHashSet();
        if (given.Count != categoryIds.Count)
            throw new McpException("Each category id may appear only once.");
        if (!given.SetEquals(existing))
        {
            var missing = existing.Except(given).Order().ToList();
            var unknown = given.Except(existing).Order().ToList();
            var problems = new List<string>();
            if (missing.Count > 0) problems.Add($"missing ids: {string.Join(", ", missing)}");
            if (unknown.Count > 0) problems.Add($"unknown ids: {string.Join(", ", unknown)}");
            throw new McpException($"Pass every category id exactly once ({string.Join("; ", problems)}).");
        }

        await mediator.Send(new ReorderSuggestionCategoriesCommand(categoryIds), ct);
        return $"{await Header(ct)}Reordered {categoryIds.Count} categories.";
    }

    [McpServerTool(Name = "set_item_categories", Title = "Set item categories", Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("Assigns categories to many shopping items at once (up to 500 per call). Invalid item or category ids are skipped and reported; the rest are saved. Unless the user told you to go ahead, show them the proposed assignments before calling this.")]
    public async Task<string> SetItemCategories(
        [Description("The assignments to save.")] List<ItemCategoryAssignment> assignments,
        CancellationToken ct = default)
    {
        EnsureCanWrite();

        if (assignments.Count == 0)
            throw new McpException("No assignments given.");
        if (assignments.Count > SetRecommendationCategoriesHandler.MaxAssignments)
            throw new McpException($"At most {SetRecommendationCategoriesHandler.MaxAssignments} assignments per call; split the batch.");

        var result = await mediator.Send(new SetRecommendationCategoriesCommand(
            assignments.Select(a => new RecommendationCategoryAssignment(a.ItemId, a.CategoryId)).ToList()), ct);

        var text = new StringBuilder(await Header(ct));
        text.AppendLine($"Updated: {result.Updated}, already correct: {result.Unchanged}");
        if (result.UnknownRecommendationIds.Count > 0)
            text.AppendLine($"Skipped unknown item ids: {string.Join(", ", result.UnknownRecommendationIds)}");
        if (result.UnknownCategoryIds.Count > 0)
            text.AppendLine($"Skipped unknown category ids: {string.Join(", ", result.UnknownCategoryIds)}");
        return text.ToString();
    }

    [McpServerTool(Name = "rename_items", Title = "Rename items", Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("Renames many shopping items at once (up to 500 per call), e.g. to strip notes, quantities or stray characters. Items with the old name on shopping lists are renamed too, so they keep their category and history. A name another item on the same list already has is refused and reported with that item's id: merge the two with merge_items instead. Unless the user told you to go ahead, show them the old and new names before calling this.")]
    public async Task<string> RenameItems(
        [Description("The renames to save.")] List<ItemRename> renames,
        CancellationToken ct = default)
    {
        EnsureCanWrite();

        if (renames.Count == 0)
            throw new McpException("No renames given.");
        if (renames.Count > RenameRecommendationsHandler.MaxRenames)
            throw new McpException($"At most {RenameRecommendationsHandler.MaxRenames} renames per call; split the batch.");

        var result = await mediator.Send(new RenameRecommendationsCommand(
            renames.Select(r => new RecommendationRename(r.ItemId, r.Name)).ToList()), ct);

        var text = new StringBuilder(await Header(ct));
        text.AppendLine($"Renamed: {result.Renamed}, already named so: {result.Unchanged}, list entries renamed with them: {result.ListItemsRenamed}");
        if (result.UnknownRecommendationIds.Count > 0)
            text.AppendLine($"Skipped unknown item ids: {string.Join(", ", result.UnknownRecommendationIds)}");
        if (result.InvalidNameIds.Count > 0)
            text.AppendLine($"Skipped empty or too long names for item ids: {string.Join(", ", result.InvalidNameIds)}");
        foreach (var conflict in result.Conflicts)
            text.AppendLine($"Not renamed: item {conflict.RecommendationId} to '{conflict.Name}' - item {conflict.ExistingRecommendationId} already has that name (merge_items can combine them).");
        return text.ToString();
    }

    [McpServerTool(Name = "merge_items", Title = "Merge duplicate items", Destructive = true, Idempotent = false, OpenWorld = false)]
    [Description("Merges duplicate shopping items into one: keepItemId stays (optionally renamed), the items in mergeItemIds are deleted. Entries already on shopping lists under a deleted item's name keep that name and lose its category. Always confirm with the user first; this cannot be undone.")]
    public async Task<string> MergeItems(
        [Description("The item to keep.")] int keepItemId,
        [Description("The duplicate items to delete.")] List<int> mergeItemIds,
        [Description("Optional new name for the kept item.")] string? name = null,
        CancellationToken ct = default)
    {
        EnsureCanWrite();

        ThrowIfFailed(await mediator.Send(
            new MergeRecommendationsCommand(keepItemId, mergeItemIds, name, null, null, null), ct), "The items could not be merged.");

        return $"{await Header(ct)}Merged {mergeItemIds.Distinct().Count()} item(s) into item {keepItemId}.";
    }

    private async Task<string> FormatItemPage(
        List<ShoppingListRecommendation> items, int limit, int offset, string what, CancellationToken ct)
    {
        var pageSize = Math.Clamp(limit, 1, MaxPageSize);
        var skip = Math.Max(offset, 0);
        var page = items.Skip(skip).Take(pageSize).ToList();

        var text = new StringBuilder(await Header(ct));
        text.AppendLine($"{items.Count} {what} in total; showing {page.Count} from offset {skip}.");
        if (page.Count == 0)
            return text.ToString();

        text.AppendLine("id | name | preferred unit | list");
        foreach (var item in page)
        {
            var hidden = item.IncludeInSuggestions ? "" : ", hidden";
            text.AppendLine($"{item.Id} | {item.Name} | {item.PreferredUnit ?? NoUnit} | list {item.ShoppingListId}{hidden}");
        }

        if (skip + page.Count < items.Count)
            text.AppendLine($"More available: call again with offset {skip + page.Count}.");
        return text.ToString();
    }

    private async Task<string> Header(CancellationToken ct)
    {
        var name = await householdRepository.Query().AsNoTracking()
            .Where(h => h.Id == householdContext.HouseholdId)
            .Select(h => h.Name)
            .FirstOrDefaultAsync(ct);
        return $"Household: {name ?? "unknown"} (id {householdContext.HouseholdId})\n";
    }

    private static void ThrowIfFailed(IResult result, string fallbackMessage)
    {
        if (result is IStatusCodeHttpResult { StatusCode: >= 400 })
            throw new McpException(result is IValueHttpResult { Value: string error } ? error : fallbackMessage);
    }

    private bool CanWrite() => HouseholdRoles.IsManager(householdContext.Role);

    private void EnsureCanWrite()
    {
        if (!CanWrite())
            throw new McpException("Only household owners and admins can change categories.");
    }
}
