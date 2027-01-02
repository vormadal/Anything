using System.Net;
using System.Text;
using System.Text.Json;
using Anything.Application.Configuration;
using Anything.Application.Services.RecipeScanning;
using Microsoft.Extensions.Options;
using NSubstitute;
using Xunit;

namespace Anything.Application.UnitTests.Services;

public class RecipeScanFormatTests
{
    [Fact]
    public void Parse_ReadsTheRecipe_AndKeepsEachEntryOnOneLine()
    {
        var recipe = RecipeScanFormat.Parse(
            """
            {"recipeFound":true,"name":" Boller ","ingredients":["250 g mel"," "],
             "steps":["Rør\nsammen."],"uncertain":["Bagetiden"]}
            """);

        Assert.NotNull(recipe);
        Assert.Equal("Boller", recipe.Name);
        Assert.Equal(["250 g mel"], recipe.Ingredients);
        Assert.Equal(["Rør sammen."], recipe.Steps);
        Assert.Equal(["Bagetiden"], recipe.Uncertain);
    }

    [Theory]
    [InlineData("""{"recipeFound":false,"name":"","ingredients":[],"steps":[],"uncertain":[]}""")]
    [InlineData("""{"recipeFound":true,"name":"Boller","ingredients":[],"steps":[]}""")]
    [InlineData("null")]
    public void Parse_WithoutARecipe_ReturnsNull(string json) =>
        Assert.Null(RecipeScanFormat.Parse(json));

    [Theory]
    [InlineData("")]
    [InlineData("Here is the recipe:")]
    [InlineData("""{"recipeFound":true,"name":"Bol""")]
    public void Parse_WithUnusableJson_Throws(string json) =>
        Assert.Throws<RecipeScanException>(() => RecipeScanFormat.Parse(json));
}

public class RecipeScanQuotaTests
{
    private readonly TimeProvider _time = Substitute.For<TimeProvider>();

    private RecipeScanQuota CreateQuota(int limit) =>
        new(Options.Create(new RecipeScanSettings { DailyLimitPerHousehold = limit }), _time);

    private void SetDay(int day) =>
        _time.GetUtcNow().Returns(new DateTimeOffset(2027, 1, day, 12, 0, 0, TimeSpan.Zero));

    [Fact]
    public void TryUse_StopsAtTheLimit_PerHousehold_AndResetsNextDay()
    {
        SetDay(1);
        var quota = CreateQuota(limit: 2);

        Assert.True(quota.TryUse(1));
        Assert.True(quota.TryUse(1));
        Assert.False(quota.TryUse(1));
        Assert.True(quota.TryUse(2));

        SetDay(2);
        Assert.True(quota.TryUse(1));
    }
}

/// <summary>Answers every request with one response and keeps the last request body.</summary>
file sealed class StubClaudeApi(HttpStatusCode status, string body) : HttpMessageHandler
{
    public string RequestBody { get; private set; } = "";

    protected override async Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request, CancellationToken cancellationToken)
    {
        RequestBody = await request.Content!.ReadAsStringAsync(cancellationToken);
        return new HttpResponseMessage(status)
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json"),
        };
    }
}

public class ClaudeRecipeScannerTests
{
    private const string RecipeJson =
        """{"recipeFound":true,"name":"Boller","ingredients":["250 g mel"],"steps":["Bag."],"uncertain":[]}""";

    private static readonly RecipePhoto[] Photos =
        [new([1, 2, 3], "image/jpeg"), new([4, 5, 6], "image/png")];

    private static string MessageJson(string stopReason, string text) => JsonSerializer.Serialize(new
    {
        id = "msg_1",
        type = "message",
        role = "assistant",
        model = "test-model",
        content = new[] { new { type = "text", text } },
        stop_reason = stopReason,
        usage = new { input_tokens = 1, output_tokens = 1 },
    });

    private static ClaudeRecipeScanner CreateScanner(HttpMessageHandler api) =>
        new(Options.Create(new ClaudeRecipeScanSettings { ApiKey = "test", Model = "test-model" }), new HttpClient(api));

    [Theory]
    [InlineData(null, null, false)]
    [InlineData("key", null, false)]
    [InlineData(null, "model", false)]
    [InlineData("key", "model", true)]
    public void IsConfigured_NeedsBothKeyAndModel(string? apiKey, string? model, bool expected) =>
        Assert.Equal(expected, new ClaudeRecipeScanner(
            Options.Create(new ClaudeRecipeScanSettings { ApiKey = apiKey, Model = model })).IsConfigured);

    [Fact]
    public async Task Scan_SendsEveryPhotoInOrder_WithTheSharedSchema()
    {
        using var api = new StubClaudeApi(HttpStatusCode.OK, MessageJson("end_turn", RecipeJson));

        var recipe = await CreateScanner(api).Scan(Photos, TestContext.Current.CancellationToken);

        Assert.Equal("Boller", recipe?.Name);

        using var request = JsonDocument.Parse(api.RequestBody);
        var root = request.RootElement;
        Assert.Equal("test-model", root.GetProperty("model").GetString());
        var content = root.GetProperty("messages")[0].GetProperty("content");
        Assert.Equal("image/jpeg", content[0].GetProperty("source").GetProperty("media_type").GetString());
        Assert.Equal(Convert.ToBase64String([1, 2, 3]), content[0].GetProperty("source").GetProperty("data").GetString());
        Assert.Equal("image/png", content[1].GetProperty("source").GetProperty("media_type").GetString());
        Assert.Equal("object", root.GetProperty("output_config").GetProperty("format")
            .GetProperty("schema").GetProperty("type").GetString());
    }

    [Theory]
    [InlineData("refusal")]
    [InlineData("max_tokens")]
    public async Task Scan_WhenTheAnswerStopsEarly_Throws(string stopReason)
    {
        using var api = new StubClaudeApi(HttpStatusCode.OK, MessageJson(stopReason, RecipeJson));

        await Assert.ThrowsAsync<RecipeScanException>(
            () => CreateScanner(api).Scan(Photos, TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task Scan_WhenTheApiRejectsTheKey_ThrowsTheProviderIndependentException()
    {
        using var api = new StubClaudeApi(HttpStatusCode.Unauthorized,
            """{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}""");

        await Assert.ThrowsAsync<RecipeScanException>(
            () => CreateScanner(api).Scan(Photos, TestContext.Current.CancellationToken));
    }
}
