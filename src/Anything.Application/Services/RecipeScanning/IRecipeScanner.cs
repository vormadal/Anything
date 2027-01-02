using Anything.Contracts.Recipes;

namespace Anything.Application.Services.RecipeScanning;

/// <summary>One page of a recipe. <paramref name="MediaType"/> is a bare type such as <c>image/jpeg</c>.</summary>
public record RecipePhoto(byte[] Data, string MediaType);

/// <summary>
/// Reads a recipe from photos of it. The only thing that knows which model or
/// service does the reading: callers, the HTTP contract and the frontend don't.
/// Instructions, output schema and parsing are shared in
/// <see cref="RecipeScanFormat"/>, so an implementation is just the transport.
/// </summary>
public interface IRecipeScanner
{
    /// <summary>False when the deployment hasn't set the scanner up; the feature is then hidden.</summary>
    bool IsConfigured { get; }

    /// <summary>
    /// Returns the recipe, or null when the photos don't show one. Throws
    /// <see cref="RecipeScanException"/> when the service fails or takes too long.
    /// </summary>
    Task<RecipeScanResponse?> Scan(IReadOnlyList<RecipePhoto> photos, CancellationToken ct = default);
}

/// <summary>The scanning service failed, whatever the provider's own error looked like.</summary>
public class RecipeScanException(string message, Exception? innerException = null)
    : Exception(message, innerException);
