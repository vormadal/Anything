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
        typos. Categorize by what the item is. Never rename items here.
        """;
}
