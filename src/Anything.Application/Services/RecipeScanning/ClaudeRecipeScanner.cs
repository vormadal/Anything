using System.Text.Json;
using Anthropic;
using Anthropic.Exceptions;
using Anthropic.Models.Beta.Messages;
using Anything.Application.Configuration;
using Anything.Contracts.Recipes;
using Microsoft.Extensions.Options;

namespace Anything.Application.Services.RecipeScanning;

/// <summary>Reads recipes with the Claude API.</summary>
public class ClaudeRecipeScanner : IRecipeScanner
{
    private const int MaxOutputTokens = 8000;
    private const string RefusalFallbackBeta = "server-side-fallback-2026-07-01";
    private const string CompletedStopReason = "end_turn";

    // nginx gives up on an API response after 60 seconds, so answer before that.
    private static readonly TimeSpan Deadline = TimeSpan.FromSeconds(55);

    private static readonly Dictionary<string, JsonElement> Schema =
        JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(RecipeScanFormat.SchemaJson)!;

    private readonly ClaudeRecipeScanSettings _settings;
    private readonly HttpClient _httpClient;

    // Its own HttpClient, not one from IHttpClientFactory: ServiceDefaults puts
    // the standard resilience handler on every factory client, and its
    // 10-second attempt timeout is shorter than a normal scan. The SDK does its
    // own retries, and Deadline bounds the whole call.
    public ClaudeRecipeScanner(IOptions<ClaudeRecipeScanSettings> settings)
        : this(settings, new HttpClient { Timeout = Timeout.InfiniteTimeSpan })
    {
    }

    internal ClaudeRecipeScanner(IOptions<ClaudeRecipeScanSettings> settings, HttpClient httpClient)
    {
        _settings = settings.Value;
        _httpClient = httpClient;
    }

    public bool IsConfigured => _settings.IsConfigured;

    public async Task<RecipeScanResponse?> Scan(IReadOnlyList<RecipePhoto> photos, CancellationToken ct = default)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(Deadline);

        BetaMessage message;
        try
        {
            var client = new AnthropicClient { ApiKey = _settings.ApiKey, HttpClient = _httpClient, MaxRetries = 1 };
            message = await client.Beta.Messages.Create(BuildRequest(photos), deadline.Token);
        }
        catch (OperationCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new RecipeScanException("The Claude API took too long.", ex);
        }
        catch (Exception ex) when (ex is AnthropicException or HttpRequestException or JsonException)
        {
            throw new RecipeScanException("The Claude API request failed.", ex);
        }

        // Anything else is a refusal or a cut-off answer, whose JSON may be incomplete.
        if (message.StopReason != CompletedStopReason)
            throw new RecipeScanException($"The Claude API stopped early: {message.StopReason?.Raw()}.");

        return RecipeScanFormat.Parse(LastText(message));
    }

    private MessageCreateParams BuildRequest(IReadOnlyList<RecipePhoto> photos)
    {
        var content = new List<BetaContentBlockParam>();
        foreach (var photo in photos)
        {
            content.Add(new BetaImageBlockParam
            {
                Source = new BetaBase64ImageSource
                {
                    Data = Convert.ToBase64String(photo.Data),
                    MediaType = photo.MediaType,
                },
            });
        }
        content.Add(new BetaTextBlockParam { Text = "Transcribe this recipe." });

        return new MessageCreateParams
        {
            Model = _settings.Model!,
            MaxTokens = MaxOutputTokens,
            System = RecipeScanFormat.Instructions,
            Messages = [new BetaUserMessageParam { Content = content }],
            // Transcription needs little reasoning, and someone is waiting.
            OutputConfig = new BetaOutputConfig
            {
                Effort = Effort.Low,
                Format = new BetaJsonOutputFormat { Schema = Schema },
            },
            // Lets another model answer if a safety filter wrongly declines a recipe.
            Fallbacks = new Default(),
            Betas = [RefusalFallbackBeta],
        };
    }

    private static string LastText(BetaMessage message)
    {
        var json = "";
        foreach (var block in message.Content)
        {
            if (block.TryPickText(out var text))
                json = text.Text;
        }
        return json;
    }
}
