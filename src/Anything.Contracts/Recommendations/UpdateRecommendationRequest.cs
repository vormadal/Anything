using System.ComponentModel.DataAnnotations;

namespace Anything.Contracts.Recommendations;

/// <summary>
/// Request to update a shopping-list recommendation. The category is not part of it: categories
/// are assigned through the MCP connector, and an update keeps whatever category is already set.
/// </summary>
/// <param name="Name">The recommendation's display name.</param>
/// <param name="PreferredUnit">Optional preferred unit pre-filled when the item is added.</param>
/// <param name="IncludeInSuggestions">
/// Whether this recommendation appears in the add-box autocomplete suggestions. Recipe-seeded
/// names are hidden (false) so they can carry a category without cluttering suggestions; set true
/// to promote one back into suggestions.
/// </param>
/// <param name="ShoppingListId">The list this suggestion belongs to.</param>
public record UpdateRecommendationRequest(
    [Required(ErrorMessage = "Name is required.")]
    [StringLength(200, MinimumLength = 1, ErrorMessage = "Name must be between 1 and 200 characters.")]
    string Name,
    [StringLength(50, ErrorMessage = "PreferredUnit must be at most 50 characters.")]
    string? PreferredUnit,
    bool IncludeInSuggestions,
    [Required(ErrorMessage = "ShoppingListId is required.")]
    [Range(1, int.MaxValue, ErrorMessage = "ShoppingListId must be greater than 0.")]
    int? ShoppingListId);
