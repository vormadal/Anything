namespace Anything.Application.Configuration;

/// <summary>
/// Settings for <c>ClaudeRecipeScanner</c> only. Both are required and neither
/// has a default: scanning is opt-in, and the model decides both price and
/// quality, so whoever runs the deployment picks it.
/// </summary>
public class ClaudeRecipeScanSettings
{
    public const string SectionName = "RecipeScan:Claude";

    /// <summary>Claude API key. Environment-only, never a config file.</summary>
    public string? ApiKey { get; init; }

    /// <summary>Claude API model ID. Must support image input and structured outputs.</summary>
    public string? Model { get; init; }

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(ApiKey) && !string.IsNullOrWhiteSpace(Model);
}
