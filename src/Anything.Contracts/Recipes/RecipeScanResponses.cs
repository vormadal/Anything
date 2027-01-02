namespace Anything.Contracts.Recipes;

/// <summary>
/// Whether this deployment can read recipes from photos. When
/// <paramref name="Enabled"/> is false the client hides the option.
/// </summary>
public record RecipeScanConfigResponse(bool Enabled, int MaxPhotos);

/// <summary>
/// A recipe read from photos, as text lines for the user to review. Nothing is
/// saved yet. <paramref name="Uncertain"/> names the parts that were hard to
/// read and need checking against the photo.
/// </summary>
public record RecipeScanResponse(string Name, List<string> Ingredients, List<string> Steps, List<string> Uncertain);
