using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Anything.API.IntegrationTests.Infrastructure;
using ModelContextProtocol;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using Xunit;

namespace Anything.API.IntegrationTests;

/// <summary>
/// Personal access tokens and the MCP endpoint they unlock. Endpoints are called
/// through plain HttpClient (not yet in the generated Kiota client — see agent.md),
/// and /mcp through the MCP SDK's own client, so the tests exercise the real
/// Streamable HTTP transport rather than hand-built JSON-RPC.
/// </summary>
public class McpEndpointTests : IntegrationTestBase
{
    private const string TokensPath = "/api/personal-access-tokens";
    private const string McpPath = "/mcp";
    private const string RecommendationsPath = "/api/shopping-list-recommendations";

    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNameCaseInsensitive = true };

    public McpEndpointTests(PostgresContainerFixture postgres) : base(postgres)
    {
    }

    // --- /api/personal-access-tokens ---

    [Fact]
    public async Task CreateToken_ReturnsSecretOnce_AndListOmitsIt()
    {
        var client = await AdminClientAsync();

        var created = await CreateTokenAsync(client, "Phone");

        Assert.StartsWith("anyt_", created.Token);
        Assert.Equal(created.Token[..created.TokenPrefix.Length], created.TokenPrefix);

        var listResponse = await client.GetAsync(TokensPath, TestContext.Current.CancellationToken);
        var body = await listResponse.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, listResponse.StatusCode);
        Assert.Contains(created.TokenPrefix, body);
        Assert.DoesNotContain(created.Token, body);
    }

    [Fact]
    public async Task CreateToken_RequiresHouseholdManager()
    {
        var memberClient = await CreateHouseholdMemberClientAsync(DefaultHouseholdId);

        var response = await memberClient.PostAsJsonAsync(TokensPath, new { name = "Phone" }, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Token_IsNotAccepted_OnApiEndpoints()
    {
        var created = await CreateTokenAsync(await AdminClientAsync(), "Phone");
        var tokenClient = Factory.CreateClient();
        tokenClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", created.Token);
        tokenClient.DefaultRequestHeaders.Add("X-Household-Id", DefaultHouseholdId.ToString());

        var response = await tokenClient.GetAsync(RecommendationsPath, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // --- /mcp authentication ---

    [Fact]
    public async Task Mcp_WithoutToken_Returns401()
    {
        var response = await PostRawMcpAsync(Factory.CreateClient());

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Mcp_WithBrowserJwt_Returns401()
    {
        var response = await PostRawMcpAsync(await AdminClientAsync());

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Mcp_WithRevokedToken_Returns401()
    {
        var adminClient = await AdminClientAsync();
        var created = await CreateTokenAsync(adminClient, "Phone");
        var revoke = await adminClient.DeleteAsync($"{TokensPath}/{created.Id}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NoContent, revoke.StatusCode);

        var tokenClient = Factory.CreateClient();
        tokenClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", created.Token);
        var response = await PostRawMcpAsync(tokenClient);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // --- /mcp tools ---

    [Fact]
    public async Task Mcp_ListsCategorizationTools()
    {
        var created = await CreateTokenAsync(await AdminClientAsync(), "Phone");
        await using var mcp = await ConnectMcpAsync(created.Token);

        var tools = await mcp.ListToolsAsync((RequestOptions?)null, TestContext.Current.CancellationToken);

        var names = tools.Select(t => t.Name).ToHashSet();
        Assert.Contains("get_household", names);
        Assert.Contains("list_categories", names);
        Assert.Contains("list_uncategorized_items", names);
        Assert.Contains("list_items", names);
        Assert.Contains("create_category", names);
        Assert.Contains("set_item_categories", names);
        Assert.Contains("list_all_items", names);
        Assert.Contains("rename_items", names);
        Assert.Contains("merge_items", names);
        Assert.Contains("rename_category", names);
        Assert.Contains("delete_category", names);
        Assert.Contains("reorder_categories", names);
    }

    [Fact]
    public async Task Mcp_GetHousehold_NamesTheTokensHousehold()
    {
        var created = await CreateTokenAsync(await AdminClientAsync(), "Phone");
        await using var mcp = await ConnectMcpAsync(created.Token);

        var text = await CallToolTextAsync(mcp, "get_household", new Dictionary<string, object?>());

        Assert.Contains($"(id {DefaultHouseholdId})", text);
    }

    [Fact]
    public async Task Mcp_SetItemCategories_CategorizesItems()
    {
        var adminClient = await AdminClientAsync();
        var categoryId = await Factory.SeedSuggestionCategoryAsync(DefaultHouseholdId, $"Dairy {Guid.NewGuid():N}");
        var item = await CreateRecommendationAsync(adminClient, $"Milk {Guid.NewGuid():N}");
        var created = await CreateTokenAsync(adminClient, "Phone");
        await using var mcp = await ConnectMcpAsync(created.Token);

        var uncategorized = await CallToolTextAsync(mcp, "list_uncategorized_items", new Dictionary<string, object?> { ["limit"] = 300 });
        Assert.Contains(item.Name, uncategorized);

        var text = await CallToolTextAsync(mcp, "set_item_categories", new Dictionary<string, object?>
        {
            ["assignments"] = Assignments((item.Id, categoryId)),
        });

        Assert.Contains("Updated: 1", text);
        var stored = await GetRecommendationAsync(adminClient, item.Id);
        Assert.Equal(categoryId, stored.CategoryId);
    }

    [Fact]
    public async Task Mcp_SetItemCategories_CannotTouchAnotherHousehold()
    {
        var adminClient = await AdminClientAsync();
        var categoryId = await Factory.SeedSuggestionCategoryAsync(DefaultHouseholdId, $"Produce {Guid.NewGuid():N}");

        var otherClient = await OtherHouseholdClientAsync();
        var foreignItem = await CreateRecommendationAsync(otherClient, $"Apples {Guid.NewGuid():N}");

        var created = await CreateTokenAsync(adminClient, "Phone");
        await using var mcp = await ConnectMcpAsync(created.Token);

        var text = await CallToolTextAsync(mcp, "set_item_categories", new Dictionary<string, object?>
        {
            ["assignments"] = Assignments((foreignItem.Id, categoryId)),
        });

        Assert.Contains("Updated: 0", text);
        Assert.Contains($"Skipped unknown item ids: {foreignItem.Id}", text);
        var stored = await GetRecommendationAsync(otherClient, foreignItem.Id);
        Assert.Null(stored.CategoryId);
    }

    [Fact]
    public async Task Mcp_RenameItems_RenamesAndReportsClashes()
    {
        var adminClient = await AdminClientAsync();
        var suffix = Guid.NewGuid().ToString("N");
        var listId = await CreateListAsync(adminClient);
        var messy = await CreateRecommendationAsync(adminClient, $"Oat milk (the good one!!) {suffix}", listId);
        var duplicate = await CreateRecommendationAsync(adminClient, $"Cheese 200g {suffix}", listId);
        var existing = await CreateRecommendationAsync(adminClient, $"Cheese {suffix}", listId);
        var created = await CreateTokenAsync(adminClient, "Phone");
        await using var mcp = await ConnectMcpAsync(created.Token);

        var text = await CallToolTextAsync(mcp, "rename_items", new Dictionary<string, object?>
        {
            ["renames"] = new JsonArray(
                new JsonObject { ["itemId"] = messy.Id, ["name"] = $"Oat milk {suffix}" },
                new JsonObject { ["itemId"] = duplicate.Id, ["name"] = existing.Name }),
        });

        Assert.Contains("Renamed: 1", text);
        Assert.Contains($"item {existing.Id} already has that name", text);
        Assert.Equal($"Oat milk {suffix}", (await GetRecommendationAsync(adminClient, messy.Id)).Name);
        Assert.Equal($"Cheese 200g {suffix}", (await GetRecommendationAsync(adminClient, duplicate.Id)).Name);
    }

    [Fact]
    public async Task Mcp_MergeItems_DeletesDuplicates()
    {
        var adminClient = await AdminClientAsync();
        var suffix = Guid.NewGuid().ToString("N");
        var listId = await CreateListAsync(adminClient);
        var keep = await CreateRecommendationAsync(adminClient, $"Butter {suffix}", listId);
        var duplicate = await CreateRecommendationAsync(adminClient, $"butter 250g {suffix}", listId);
        var created = await CreateTokenAsync(adminClient, "Phone");
        await using var mcp = await ConnectMcpAsync(created.Token);

        var text = await CallToolTextAsync(mcp, "merge_items", new Dictionary<string, object?>
        {
            ["keepItemId"] = keep.Id,
            ["mergeItemIds"] = new JsonArray(duplicate.Id),
        });

        Assert.Contains($"into item {keep.Id}", text);
        var all = await adminClient.GetFromJsonAsync<RecommendationDto[]>($"{RecommendationsPath}/all", JsonOptions, TestContext.Current.CancellationToken);
        Assert.DoesNotContain(all!, r => r.Id == duplicate.Id);
    }

    [Fact]
    public async Task Mcp_CreateCategory_ReusesExistingName()
    {
        var adminClient = await AdminClientAsync();
        var name = $"Bakery {Guid.NewGuid():N}";
        var existingId = await Factory.SeedSuggestionCategoryAsync(DefaultHouseholdId, name);
        var created = await CreateTokenAsync(adminClient, "Phone");
        await using var mcp = await ConnectMcpAsync(created.Token);

        var text = await CallToolTextAsync(mcp, "create_category", new Dictionary<string, object?> { ["name"] = name.ToUpperInvariant() });

        Assert.Contains($"Category already exists: {existingId}", text);
    }

    [Fact]
    public async Task Mcp_RenameCategory_RenamesIt()
    {
        var adminClient = await AdminClientAsync();
        var categoryId = await Factory.SeedSuggestionCategoryAsync(DefaultHouseholdId, $"Diary {Guid.NewGuid():N}");
        var newName = $"Dairy {Guid.NewGuid():N}";
        var created = await CreateTokenAsync(adminClient, "Phone");
        await using var mcp = await ConnectMcpAsync(created.Token);

        await CallToolTextAsync(mcp, "rename_category", new Dictionary<string, object?>
        {
            ["categoryId"] = categoryId,
            ["name"] = newName,
        });

        var categories = await CallToolTextAsync(mcp, "list_categories", new Dictionary<string, object?>());
        Assert.Contains($"{categoryId} | {newName} |", categories);
    }

    [Fact]
    public async Task Mcp_DeleteCategory_UncategorizesItsItems()
    {
        var adminClient = await AdminClientAsync();
        var categoryId = await Factory.SeedSuggestionCategoryAsync(DefaultHouseholdId, $"Frozen {Guid.NewGuid():N}");
        var item = await CreateRecommendationAsync(adminClient, $"Peas {Guid.NewGuid():N}");
        await Factory.SetRecommendationCategoryAsync(item.Id, categoryId);
        var created = await CreateTokenAsync(adminClient, "Phone");
        await using var mcp = await ConnectMcpAsync(created.Token);

        await CallToolTextAsync(mcp, "delete_category", new Dictionary<string, object?> { ["categoryId"] = categoryId });

        var categories = await CallToolTextAsync(mcp, "list_categories", new Dictionary<string, object?>());
        Assert.DoesNotContain($"{categoryId} |", categories);
        Assert.Null((await GetRecommendationAsync(adminClient, item.Id)).CategoryId);
    }

    [Fact]
    public async Task Mcp_ReorderCategories_SetsDisplayOrder()
    {
        var adminClient = await AdminClientAsync();
        var first = await Factory.SeedSuggestionCategoryAsync(DefaultHouseholdId, "Produce", sortOrder: 0);
        var second = await Factory.SeedSuggestionCategoryAsync(DefaultHouseholdId, "Dairy", sortOrder: 1);
        var created = await CreateTokenAsync(adminClient, "Phone");
        await using var mcp = await ConnectMcpAsync(created.Token);

        await CallToolTextAsync(mcp, "reorder_categories", new Dictionary<string, object?>
        {
            ["categoryIds"] = new JsonArray(second, first),
        });

        var categories = await CallToolTextAsync(mcp, "list_categories", new Dictionary<string, object?>());
        Assert.True(categories.IndexOf("| Dairy |", StringComparison.Ordinal) < categories.IndexOf("| Produce |", StringComparison.Ordinal));
    }

    // --- helpers ---

    private async Task<HttpClient> AdminClientAsync() => GetAuthenticatedHttpClient(await GetAdminTokenAsync());

    private async Task<HttpClient> OtherHouseholdClientAsync()
    {
        var token = await GetAdminTokenAsync();
        var client = Factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var response = await client.PostAsJsonAsync("/api/households", new { name = $"Other {Guid.NewGuid():N}" }, TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        var household = await response.Content.ReadFromJsonAsync<IdDto>(JsonOptions, TestContext.Current.CancellationToken);
        client.DefaultRequestHeaders.Add("X-Household-Id", household!.Id.ToString());
        return client;
    }

    private static async Task<CreatedTokenDto> CreateTokenAsync(HttpClient client, string name)
    {
        var response = await client.PostAsJsonAsync(TokensPath, new { name }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<CreatedTokenDto>(JsonOptions, TestContext.Current.CancellationToken))!;
    }

    private static async Task<int> CreateListAsync(HttpClient client)
    {
        var response = await client.PostAsJsonAsync("/api/checklists", new { name = $"List {Guid.NewGuid():N}" }, TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<IdDto>(JsonOptions, TestContext.Current.CancellationToken))!.Id;
    }

    /// <summary>
    /// Creates a suggestion the only way the app does: by adding an item to a list. Pass
    /// <paramref name="listId"/> when items must share a list (renames clash per list).
    /// </summary>
    private static async Task<RecommendationDto> CreateRecommendationAsync(HttpClient client, string name, int? listId = null)
    {
        var id = listId ?? await CreateListAsync(client);
        var response = await client.PostAsJsonAsync($"/api/checklists/{id}/items", new { name }, TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        var all = await client.GetFromJsonAsync<RecommendationDto[]>($"{RecommendationsPath}/all?shoppingListId={id}", JsonOptions, TestContext.Current.CancellationToken);
        return Assert.Single(all!, r => r.Name == name);
    }

    private static async Task<RecommendationDto> GetRecommendationAsync(HttpClient client, int id)
    {
        var all = await client.GetFromJsonAsync<RecommendationDto[]>($"{RecommendationsPath}/all", JsonOptions, TestContext.Current.CancellationToken);
        return Assert.Single(all!, r => r.Id == id);
    }

    private static JsonNode Assignments(params (int ItemId, int CategoryId)[] pairs) =>
        new JsonArray(pairs.Select(p => (JsonNode)new JsonObject
        {
            ["itemId"] = p.ItemId,
            ["categoryId"] = p.CategoryId,
        }).ToArray());

    /// <summary>A bare JSON-RPC POST, for checking authentication before any MCP handshake.</summary>
    private static Task<HttpResponseMessage> PostRawMcpAsync(HttpClient client)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, McpPath)
        {
            Content = new StringContent("""{"jsonrpc":"2.0","id":1,"method":"tools/list"}""", Encoding.UTF8, "application/json"),
        };
        request.Headers.Accept.ParseAdd("application/json");
        request.Headers.Accept.ParseAdd("text/event-stream");
        return client.SendAsync(request, TestContext.Current.CancellationToken);
    }

    private async Task<McpClient> ConnectMcpAsync(string token)
    {
        var httpClient = Factory.CreateClient();
        httpClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var transport = new HttpClientTransport(
            new HttpClientTransportOptions
            {
                Endpoint = new Uri(httpClient.BaseAddress!, McpPath),
                TransportMode = HttpTransportMode.StreamableHttp,
            },
            httpClient,
            null,
            true);
        return await McpClient.CreateAsync(transport, cancellationToken: TestContext.Current.CancellationToken);
    }

    private static async Task<string> CallToolTextAsync(McpClient mcp, string tool, Dictionary<string, object?> arguments)
    {
        var result = await mcp.CallToolAsync(tool, arguments, cancellationToken: TestContext.Current.CancellationToken);
        var text = string.Concat(result.Content.OfType<TextContentBlock>().Select(b => b.Text));
        Assert.True(result.IsError != true, text);
        return text;
    }

    private record IdDto(int Id);
    private record RecommendationDto(int Id, string Name, int? CategoryId);
    private record CreatedTokenDto(int Id, string Name, string TokenPrefix, string Token);
}
