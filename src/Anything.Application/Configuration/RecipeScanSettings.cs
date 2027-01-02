namespace Anything.Application.Configuration;

/// <summary>Provider-independent settings for reading recipes from photos.</summary>
public class RecipeScanSettings
{
    public const string SectionName = "RecipeScan";

    /// <summary>Scans one household may start per UTC day, since each one may cost money.</summary>
    public int DailyLimitPerHousehold { get; init; } = 30;
}
