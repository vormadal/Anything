using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Anything.API.IntegrationTests.Infrastructure;
using Xunit;

namespace Anything.API.IntegrationTests;

public class ShoppingListRecommendationEndpointTests : IntegrationTestBase
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private HttpClient? _authenticatedHttpClient;
    private HttpClient? _userHttpClient;
    private int? _defaultListId;

    public ShoppingListRecommendationEndpointTests(PostgresContainerFixture postgres) : base(postgres)
    {
    }

    private async Task<HttpClient> GetAuthenticatedHttpClientAsync()
    {
        if (_authenticatedHttpClient == null)
        {
            var token = await GetAdminTokenAsync();
            _authenticatedHttpClient = GetAuthenticatedHttpClient(token);
        }
        return _authenticatedHttpClient;
    }

    private async Task<HttpClient> GetUserHttpClientAsync()
    {
        if (_userHttpClient == null)
        {
            var adminClient = await GetAuthenticatedHttpClientAsync();
            var inviteResponse = await adminClient.PostAsJsonAsync("/api/auth/invites", new { email = "user@test.com" });
            var inviteResult = await inviteResponse.Content.ReadFromJsonAsync<InviteResponse>(JsonOptions);
            var inviteToken = inviteResult!.Token;

            await HttpClient.PostAsJsonAsync("/api/auth/register", new
            {
                email = "user@test.com",
                password = "User123!",
                name = "Test User",
                inviteToken
            });

            var loginResponse = await HttpClient.PostAsJsonAsync("/api/auth/login", new
            {
                email = "user@test.com",
                password = "User123!"
            });
            var loginResult = await loginResponse.Content.ReadFromJsonAsync<LoginResponse>(JsonOptions);
            _userHttpClient = GetAuthenticatedHttpClient(loginResult!.AccessToken);
        }
        return _userHttpClient;
    }

    private async Task<int> CreateShoppingListAsync(string name)
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.PostAsJsonAsync("/api/checklists", new { name });
        var result = await response.Content.ReadFromJsonAsync<ShoppingListDto>(JsonOptions);
        return result!.Id;
    }

    private async Task AddShoppingListItemAsync(int listId, string itemName)
    {
        var client = await GetAuthenticatedHttpClientAsync();
        await client.PostAsJsonAsync($"/api/checklists/{listId}/items", new { name = itemName });
    }

    /// <summary>Creates a suggestion on <paramref name="listId"/>, or on one list shared by the test when omitted.</summary>
    private async Task<RecommendationDto> CreateRecommendationAsync(string name, int? listId = null)
    {
        listId ??= _defaultListId ??= await CreateShoppingListAsync("Default List");
        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.PostAsJsonAsync("/api/shopping-list-recommendations",
            new { name, preferredUnit = (string?)null, shoppingListId = listId });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<RecommendationDto>(JsonOptions))!;
    }

    private async Task SetIncludeInSuggestionsAsync(RecommendationDto rec, bool includeInSuggestions)
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.PutAsJsonAsync($"/api/shopping-list-recommendations/{rec.Id}",
            new { name = rec.Name, preferredUnit = (string?)null, includeInSuggestions, shoppingListId = rec.ShoppingListId });
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    // --- GET /api/shopping-list-recommendations ---

    [Fact]
    public async Task GetRecommendations_WhenEmpty_ReturnsEmptyList()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.GetAsync("/api/shopping-list-recommendations");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var result = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(result);
        Assert.Empty(result);
    }

    [Fact]
    public async Task GetRecommendations_RequiresAuthentication()
    {
        var response = await HttpClient.GetAsync("/api/shopping-list-recommendations");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task AddShoppingListItem_CreatesRecommendation()
    {
        var listId = await CreateShoppingListAsync("Test List");
        await AddShoppingListItemAsync(listId, "Milk");

        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.GetAsync("/api/shopping-list-recommendations");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var result = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(result);
        Assert.Contains(result, r => r.Name == "Milk");
    }

    // --- GET /api/shopping-list-recommendations/all ---

    [Fact]
    public async Task AddShoppingListItem_CreatesRecommendationInAllList()
    {
        var listId = await CreateShoppingListAsync("Test List");
        await AddShoppingListItemAsync(listId, "Bread");

        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.GetAsync("/api/shopping-list-recommendations/all");
        var result = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);

        Assert.NotNull(result);
        Assert.Contains(result, r => r.Name == "Bread");
    }

    [Fact]
    public async Task AddShoppingListItem_DoesNotCreateDuplicateRecommendation_SameList()
    {
        var listId = await CreateShoppingListAsync("Test List");
        await AddShoppingListItemAsync(listId, "Eggs");
        await AddShoppingListItemAsync(listId, "eggs"); // lowercase - same item, same list

        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.GetAsync("/api/shopping-list-recommendations/all");
        var result = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);

        Assert.NotNull(result);
        Assert.Single(result.Where(r => r.Name!.ToLower() == "eggs"));
    }

    [Fact]
    public async Task AddShoppingListItem_CreatesSeparateRecommendationsPerList()
    {
        var listId = await CreateShoppingListAsync("Groceries");
        await AddShoppingListItemAsync(listId, "Nails");

        var listId2 = await CreateShoppingListAsync("Hardware");
        await AddShoppingListItemAsync(listId2, "Nails");

        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.GetAsync("/api/shopping-list-recommendations/all");
        var result = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);

        Assert.NotNull(result);
        var nails = result.Where(r => r.Name == "Nails").ToList();
        // Each list builds its own suggestion pool, so the same name yields two list-specific rows.
        Assert.Equal(2, nails.Count);
        Assert.Contains(nails, r => r.ShoppingListId == listId);
        Assert.Contains(nails, r => r.ShoppingListId == listId2);
    }

    [Fact]
    public async Task AddShoppingListItem_CreatesNewRecommendation_AfterExistingOneDeleted()
    {
        // Create and delete a recommendation
        var rec = await CreateRecommendationAsync("Flour");
        var client = await GetAuthenticatedHttpClientAsync();
        await client.DeleteAsync($"/api/shopping-list-recommendations/{rec.Id}");

        // Adding a shopping list item with same name should create a new recommendation
        var listId = await CreateShoppingListAsync("Test List");
        await AddShoppingListItemAsync(listId, "Flour");

        var response = await client.GetAsync("/api/shopping-list-recommendations/all");
        var result = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(result);
        Assert.Contains(result, r => r.Name == "Flour");
    }

    [Fact]
    public async Task DeleteRecommendation_RemovesFromApprovedList()
    {
        var listId = await CreateShoppingListAsync("Test List");
        await AddShoppingListItemAsync(listId, "Sugar");

        var client = await GetAuthenticatedHttpClientAsync();
        var allResponse = await client.GetAsync("/api/shopping-list-recommendations/all");
        var all = await allResponse.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        var recommendation = all!.First(r => r.Name == "Sugar");

        var deleteResponse = await client.DeleteAsync($"/api/shopping-list-recommendations/{recommendation.Id}");
        Assert.Equal(HttpStatusCode.NoContent, deleteResponse.StatusCode);

        var afterResponse = await client.GetAsync("/api/shopping-list-recommendations");
        var after = await afterResponse.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(after);
        Assert.DoesNotContain(after, r => r.Name == "Sugar");
    }

    [Fact]
    public async Task DeleteRecommendation_RequiresAdminRole()
    {
        var rec = await CreateRecommendationAsync("Salt");

        var userClient = await GetUserHttpClientAsync();
        var deleteResponse = await userClient.DeleteAsync($"/api/shopping-list-recommendations/{rec.Id}");
        Assert.Equal(HttpStatusCode.Forbidden, deleteResponse.StatusCode);
    }

    [Fact]
    public async Task DeleteRecommendation_ReturnsNotFoundForNonExistentId()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.DeleteAsync("/api/shopping-list-recommendations/99999");
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    // --- PUT /api/shopping-list-recommendations/{id} ---

    [Fact]
    public async Task UpdateRecommendation_KeepsCategory()
    {
        // Categories are assigned over MCP; an update from the app must not clear one.
        var rec = await CreateRecommendationAsync("Yogurt");
        var categoryId = await Factory.SeedSuggestionCategoryAsync(DefaultHouseholdId, "Dairy");
        await Factory.SetRecommendationCategoryAsync(rec.Id, categoryId);

        var client = await GetAuthenticatedHttpClientAsync();
        var updateResponse = await client.PutAsJsonAsync($"/api/shopping-list-recommendations/{rec.Id}",
            new { name = "Greek yogurt", preferredUnit = (string?)null, includeInSuggestions = true, shoppingListId = rec.ShoppingListId });
        Assert.Equal(HttpStatusCode.NoContent, updateResponse.StatusCode);

        var all = await client.GetFromJsonAsync<RecommendationDto[]>("/api/shopping-list-recommendations/all", JsonOptions);
        var stored = Assert.Single(all!, r => r.Id == rec.Id);
        Assert.Equal("Greek yogurt", stored.Name);
        Assert.Equal(categoryId, stored.CategoryId);
    }

    [Fact]
    public async Task UpdateRecommendation_WithoutShoppingListId_ReturnsBadRequest()
    {
        var rec = await CreateRecommendationAsync("Kefir");
        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.PutAsJsonAsync($"/api/shopping-list-recommendations/{rec.Id}",
            new { name = "Kefir", preferredUnit = (string?)null, includeInSuggestions = true });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task UpdateRecommendation_CanHideAndPromoteInSuggestions()
    {
        var rec = await CreateRecommendationAsync("Paprika");
        var client = await GetAuthenticatedHttpClientAsync();

        // Hide it from the suggestions feed.
        await SetIncludeInSuggestionsAsync(rec, false);

        var hiddenResponse = await client.GetAsync("/api/shopping-list-recommendations");
        var hidden = await hiddenResponse.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(hidden);
        Assert.DoesNotContain(hidden, r => r.Name == "Paprika");

        // Promote it back into suggestions.
        await SetIncludeInSuggestionsAsync(rec, true);

        var promotedResponse = await client.GetAsync("/api/shopping-list-recommendations");
        var promoted = await promotedResponse.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(promoted);
        Assert.Contains(promoted, r => r.Name == "Paprika");
    }

    [Fact]
    public async Task SearchRecommendations_RanksSubstringMatchesFirst()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        await CreateRecommendationAsync("Milk");
        await CreateRecommendationAsync("Oat milk");
        await CreateRecommendationAsync("Butter");

        var response = await client.GetAsync("/api/shopping-list-recommendations/search?query=milk");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var results = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(results);

        var names = results.Select(r => r.Name).ToList();
        Assert.Contains("Milk", names);
        Assert.Contains("Oat milk", names);
        Assert.DoesNotContain("Butter", names);
        // Prefix match ("Milk") ranks before the mid-string match ("Oat milk").
        Assert.True(names.IndexOf("Milk") < names.IndexOf("Oat milk"));
    }

    [Fact]
    public async Task SearchRecommendations_ToleratesTypo()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        await CreateRecommendationAsync("Tomato");
        await CreateRecommendationAsync("Cucumber");

        // "tomatoe" is a common misspelling; substring LIKE would miss it.
        var response = await client.GetAsync("/api/shopping-list-recommendations/search?query=tomatoe");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var results = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(results);

        Assert.Contains(results, r => r.Name == "Tomato");
        Assert.DoesNotContain(results, r => r.Name == "Cucumber");
    }

    [Fact]
    public async Task SearchRecommendations_BlankQuery_ReturnsAlphabeticalList()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        await CreateRecommendationAsync("Banana");
        await CreateRecommendationAsync("Apple");

        var response = await client.GetAsync("/api/shopping-list-recommendations/search");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var results = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(results);

        var names = results.Select(r => r.Name).ToList();
        Assert.True(names.IndexOf("Apple") < names.IndexOf("Banana"));
    }

    [Fact]
    public async Task SearchRecommendations_RequiresAuthentication()
    {
        var response = await HttpClient.GetAsync("/api/shopping-list-recommendations/search?query=milk");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task SearchRecommendations_ExcludesHiddenRecommendations()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var hidden = await CreateRecommendationAsync("Zucchini");
        await SetIncludeInSuggestionsAsync(hidden, false);
        await CreateRecommendationAsync("Zesty Lime");

        // Non-blank query: a substring match on a hidden recommendation must not surface.
        var searchResponse = await client.GetAsync("/api/shopping-list-recommendations/search?query=zu");
        var searchResults = await searchResponse.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(searchResults);
        Assert.DoesNotContain(searchResults, r => r.Name == "Zucchini");

        // Blank query: the alphabetical fallback list must also exclude it.
        var blankResponse = await client.GetAsync("/api/shopping-list-recommendations/search");
        var blankResults = await blankResponse.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(blankResults);
        Assert.DoesNotContain(blankResults, r => r.Name == "Zucchini");
        Assert.Contains(blankResults, r => r.Name == "Zesty Lime");
    }

    [Fact]
    public async Task SearchRecommendations_WithShoppingListId_ExcludesOtherList()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var listA = await CreateShoppingListAsync("List A");
        var listB = await CreateShoppingListAsync("List B");
        await AddShoppingListItemAsync(listA, "Alpha Own");
        await AddShoppingListItemAsync(listB, "Beta Own");

        var response = await client.GetAsync($"/api/shopping-list-recommendations/search?shoppingListId={listA}");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var results = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(results);

        Assert.Contains(results, r => r.Name == "Alpha Own");
        Assert.DoesNotContain(results, r => r.Name == "Beta Own");

        // Without a list the whole household is searched (the recipe-ingredient autocomplete).
        var householdWide = await client.GetFromJsonAsync<RecommendationDto[]>("/api/shopping-list-recommendations/search", JsonOptions);
        Assert.Contains(householdWide!, r => r.Name == "Alpha Own");
        Assert.Contains(householdWide!, r => r.Name == "Beta Own");
    }

    // --- GET /api/shopping-list-recommendations/all filters ---

    [Fact]
    public async Task GetAllRecommendations_IncludeInSuggestionsFalse_ReturnsOnlyHidden()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        await CreateRecommendationAsync("ShownItem");
        var hidden = await CreateRecommendationAsync("HiddenItem");
        await SetIncludeInSuggestionsAsync(hidden, false);

        var response = await client.GetAsync("/api/shopping-list-recommendations/all?includeInSuggestions=false");
        var result = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);

        Assert.NotNull(result);
        Assert.Contains(result, r => r.Name == "HiddenItem");
        Assert.DoesNotContain(result, r => r.Name == "ShownItem");
    }

    // --- POST with ShoppingListId ---

    [Fact]
    public async Task CreateRecommendation_WithShoppingListId_AssignsList()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var listId = await CreateShoppingListAsync("Assign List");

        var response = await client.PostAsJsonAsync("/api/shopping-list-recommendations",
            new { name = "Assigned", preferredUnit = (string?)null, shoppingListId = listId });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = await response.Content.ReadFromJsonAsync<RecommendationDto>(JsonOptions);
        Assert.Equal(listId, created!.ShoppingListId);
    }

    [Fact]
    public async Task CreateRecommendation_WithoutShoppingListId_ReturnsBadRequest()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.PostAsJsonAsync("/api/shopping-list-recommendations",
            new { name = "Nowhere", preferredUnit = (string?)null });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task CreateRecommendation_WithForeignListId_ReturnsNotFound()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.PostAsJsonAsync("/api/shopping-list-recommendations",
            new { name = "BadList", preferredUnit = (string?)null, shoppingListId = 999999 });
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    // --- DELETE /api/shopping-list-recommendations/by-list/{shoppingListId} ---

    [Fact]
    public async Task DeleteRecommendationsForList_RemovesOnlyThatListsOwn()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var listA = await CreateShoppingListAsync("Del List A");
        var listB = await CreateShoppingListAsync("Del List B");
        await AddShoppingListItemAsync(listA, "AOwn1");
        await AddShoppingListItemAsync(listA, "AOwn2");
        await AddShoppingListItemAsync(listB, "BOwn1");

        var deleteResponse = await client.DeleteAsync($"/api/shopping-list-recommendations/by-list/{listA}");
        Assert.Equal(HttpStatusCode.NoContent, deleteResponse.StatusCode);

        var response = await client.GetAsync("/api/shopping-list-recommendations/all");
        var result = await response.Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(result);
        Assert.DoesNotContain(result, r => r.Name == "AOwn1");
        Assert.DoesNotContain(result, r => r.Name == "AOwn2");
        Assert.Contains(result, r => r.Name == "BOwn1");
    }

    [Fact]
    public async Task DeleteRecommendationsForList_RequiresAdminRole()
    {
        var listId = await CreateShoppingListAsync("Guarded List");
        var userClient = await GetUserHttpClientAsync();
        var response = await userClient.DeleteAsync($"/api/shopping-list-recommendations/by-list/{listId}");
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task DeleteRecommendationsForList_ReturnsNotFoundForForeignList()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var response = await client.DeleteAsync("/api/shopping-list-recommendations/by-list/999999");
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    // --- POST /api/shopping-list-recommendations/transfer ---

    [Fact]
    public async Task TransferRecommendations_MovesToOtherList()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var sourceId = await CreateShoppingListAsync("Source List");
        var targetId = await CreateShoppingListAsync("Target List");
        await CreateRecommendationAsync("Milk", sourceId);
        await CreateRecommendationAsync("Bread", sourceId);

        var response = await client.PostAsJsonAsync("/api/shopping-list-recommendations/transfer",
            new { fromShoppingListId = sourceId, toShoppingListId = targetId });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var result = await response.Content.ReadFromJsonAsync<TransferResponseDto>(JsonOptions);
        Assert.NotNull(result);
        Assert.Equal(2, result!.Moved);
        Assert.Equal(0, result.Dropped);

        var all = await (await client.GetAsync("/api/shopping-list-recommendations/all"))
            .Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(all);
        Assert.Contains(all, r => r.Name == "Milk" && r.ShoppingListId == targetId);
        Assert.Contains(all, r => r.Name == "Bread" && r.ShoppingListId == targetId);
        Assert.DoesNotContain(all, r => r.ShoppingListId == sourceId);
    }

    [Fact]
    public async Task TransferRecommendations_DropsDestinationDuplicates()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var sourceId = await CreateShoppingListAsync("Source List");
        var targetId = await CreateShoppingListAsync("Dup List");
        await CreateRecommendationAsync("Milk", sourceId);
        await CreateRecommendationAsync("Milk", targetId);

        var response = await client.PostAsJsonAsync("/api/shopping-list-recommendations/transfer",
            new { fromShoppingListId = sourceId, toShoppingListId = targetId });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var result = await response.Content.ReadFromJsonAsync<TransferResponseDto>(JsonOptions);
        Assert.NotNull(result);
        Assert.Equal(0, result!.Moved);
        Assert.Equal(1, result.Dropped);

        var all = await (await client.GetAsync("/api/shopping-list-recommendations/all"))
            .Content.ReadFromJsonAsync<RecommendationDto[]>(JsonOptions);
        Assert.NotNull(all);
        var milks = all!.Where(r => r.Name == "Milk").ToList();
        Assert.Single(milks);
        Assert.Equal(targetId, milks[0].ShoppingListId);
    }

    [Fact]
    public async Task TransferRecommendations_SameList_ReturnsBadRequest()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var listId = await CreateShoppingListAsync("Only List");
        var response = await client.PostAsJsonAsync("/api/shopping-list-recommendations/transfer",
            new { fromShoppingListId = listId, toShoppingListId = listId });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task TransferRecommendations_MissingList_ReturnsBadRequest()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var listId = await CreateShoppingListAsync("Only List");
        var response = await client.PostAsJsonAsync("/api/shopping-list-recommendations/transfer",
            new { fromShoppingListId = (int?)null, toShoppingListId = listId });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task TransferRecommendations_ForeignList_ReturnsNotFound()
    {
        var client = await GetAuthenticatedHttpClientAsync();
        var listId = await CreateShoppingListAsync("Mine");
        var response = await client.PostAsJsonAsync("/api/shopping-list-recommendations/transfer",
            new { fromShoppingListId = listId, toShoppingListId = 999999 });
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task TransferRecommendations_RequiresAdminRole()
    {
        var userClient = await GetUserHttpClientAsync();
        var response = await userClient.PostAsJsonAsync("/api/shopping-list-recommendations/transfer",
            new { fromShoppingListId = 1, toShoppingListId = 2 });
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    private record LoginResponse(string AccessToken, string RefreshToken, string Email, string Name, string Role);
    private record InviteResponse(string InviteUrl, string Token);
    private record ShoppingListDto(int Id, string Name);
    private record RecommendationDto(int Id, string? Name, int? CategoryId = null, bool IncludeInSuggestions = true, int ShoppingListId = 0);
    private record TransferResponseDto(int Moved, int Dropped);
}
