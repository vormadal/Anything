using System.ComponentModel.DataAnnotations;

namespace Anything.Contracts.Recommendations;

/// <summary>
/// Request to move every suggestion from one shopping list to another in bulk.
/// </summary>
/// <param name="FromShoppingListId">Source list.</param>
/// <param name="ToShoppingListId">Destination list. Suggestions whose name already exists there are dropped, not moved.</param>
public record TransferRecommendationsRequest(
    [Required(ErrorMessage = "FromShoppingListId is required.")]
    [Range(1, int.MaxValue, ErrorMessage = "FromShoppingListId must be greater than 0.")]
    int? FromShoppingListId,
    [Required(ErrorMessage = "ToShoppingListId is required.")]
    [Range(1, int.MaxValue, ErrorMessage = "ToShoppingListId must be greater than 0.")]
    int? ToShoppingListId);
