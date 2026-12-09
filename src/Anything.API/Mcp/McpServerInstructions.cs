namespace Anything.API.Mcp;

/// <summary>
/// Sent to the MCP client at initialization; Claude reads it as guidance for
/// using this server's tools.
/// </summary>
public static class McpServerInstructions
{
    public const string Text = """
        This server manages one household in the Anything app: the household the
        connection's access token was created for. Tools never act on any other
        household.

        Main task: put shopping items into categories (Dairy, Produce, ...), so
        shopping lists sort by section.

        Suggested workflow:
        1. Call get_household and tell the user which household you're working on.
        2. Call list_categories. Reuse existing categories; only suggest a new one
           when no existing category fits several items.
        3. Page through list_uncategorized_items (100 at a time).
        4. Propose assignments as a compact table, grouped by category, and flag
           items you're unsure about. Save them with set_item_categories once the
           user agrees, or right away if they told you to go ahead.
        5. Repeat until nothing is uncategorized, then summarise what changed.

        Item names are free text typed by people: some contain notes, brands or
        typos. Categorize by what the item is, and don't rename items while
        categorizing unless the user asks.

        Second task, on request: clean up item names.
        1. Page through list_all_items.
        2. Propose renames as an old -> new table: strip notes, quantities, stray
           punctuation and emoji, fix obvious typos, keep the user's language and
           brands that matter. Leave names that are already fine alone.
        3. Save with rename_items once the user agrees. Entries on shopping lists
           are renamed along with the item.
        4. A rename that clashes with an existing item is reported, not saved.
           Offer to combine the two with merge_items, which deletes the duplicates
           and needs the user's explicit OK.

        Categories themselves are managed here too (the app has no screen for
        it): rename_category, delete_category (items become uncategorized; ask
        first) and reorder_categories, which sets the order sections appear in
        on a shopping list.

        Every item belongs to one shopping list; the same name on two lists is
        two items, each with its own category.

        Recipe tags, on request: tags like Vegetarian, Quick or Dessert, used to
        filter recipes and plan meals.
        1. Call list_recipe_tags and reuse existing tags; keep the household's
           language and spelling, and suggest a new tag only when it fits several
           recipes.
        2. Read recipes with list_recipes (untaggedOnly=true to fill gaps, tag=...
           to review one tag, includeSteps=true when the method matters) or
           get_recipe for one recipe in full. Judge each dish by its name,
           ingredients, cook time, notes and steps, not the name alone.
        3. Propose tags as a compact table and flag recipes you're unsure about.
           Save with add_recipe_tags once the user agrees, and take tags off with
           remove_recipe_tags. Both leave a recipe's other tags alone and accept
           one recipe or many per call.
        4. To tidy the tags themselves: rename_recipe_tag (renaming onto an
           existing tag merges them; also fixes casing) and delete_recipe_tag
           (removes it from every recipe; ask first). Tags match ignoring case.
        """;
}
