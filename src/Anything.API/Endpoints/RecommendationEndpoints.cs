using Anything.API.Authorization;
using Anything.Application.Features.Recommendations.Commands;
using Anything.Application.Features.Recommendations.Queries;
using Anything.Contracts.Recommendations;
using Anything.Core.Entities;
using Anything.Mediator;
using Microsoft.AspNetCore.Mvc;

namespace Anything.API.Endpoints;

public static class RecommendationEndpoints
{
    public static void MapRecommendationEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/shopping-list-recommendations");

        group.MapGet("/", async (IMediator mediator) =>
        {
            return await mediator.Send(new GetAllRecommendationsQuery(SuggestableOnly: true));
        })
        .WithName("GetRecommendations")
        .Produces<List<ShoppingListRecommendation>>(StatusCodes.Status200OK)
        .RequireAuthorization();

        group.MapPost("/", async ([FromBody] CreateRecommendationRequest request, IMediator mediator) =>
        {
            return await mediator.Send(new CreateRecommendationCommand(request.Name, request.PreferredUnit, request.ShoppingListId!.Value));
        })
        .WithName("CreateRecommendation")
        .Produces<ShoppingListRecommendation>(StatusCodes.Status201Created)
        .Produces(StatusCodes.Status404NotFound)
        .WithParameterValidation()
        .RequireAuthorization()
        .RequireHouseholdManager();

        // Ranked, typo-tolerant search backing the item-suggestion typeahead and
        // the recommendations admin search — avoids loading the whole list client-side.
        // shoppingListId scopes results to that list's suggestions; without it the whole household is searched.
        group.MapGet("/search", async ([FromQuery] string? query, [FromQuery] int? limit, [FromQuery] int? shoppingListId, IMediator mediator) =>
        {
            return await mediator.Send(new SearchRecommendationsQuery(query, limit ?? 20, shoppingListId));
        })
        .WithName("SearchRecommendations")
        .Produces<List<ShoppingListRecommendation>>(StatusCodes.Status200OK)
        .RequireAuthorization();

        group.MapGet("/all", async (
            [FromQuery] int? shoppingListId,
            [FromQuery] bool? includeInSuggestions,
            IMediator mediator) =>
        {
            return await mediator.Send(new GetAllRecommendationsQuery(
                SuggestableOnly: false,
                ShoppingListId: shoppingListId,
                IncludeInSuggestions: includeInSuggestions));
        })
        .WithName("GetAllRecommendations")
        .Produces<List<ShoppingListRecommendation>>(StatusCodes.Status200OK)
        .RequireAuthorization();

        group.MapPut("/{id}", async (int id, [FromBody] UpdateRecommendationRequest request, IMediator mediator) =>
        {
            return await mediator.Send(new UpdateRecommendationCommand(id, request.Name, request.PreferredUnit, request.IncludeInSuggestions, request.ShoppingListId!.Value));
        })
        .WithName("UpdateRecommendation")
        .Produces(StatusCodes.Status204NoContent)
        .Produces(StatusCodes.Status404NotFound)
        .WithParameterValidation()
        .RequireAuthorization()
        .RequireHouseholdManager();

        group.MapDelete("/{id}", async (int id, IMediator mediator) =>
        {
            return await mediator.Send(new DeleteRecommendationCommand(id));
        })
        .WithName("DeleteRecommendation")
        .Produces(StatusCodes.Status204NoContent)
        .Produces(StatusCodes.Status404NotFound)
        .RequireAuthorization()
        .RequireHouseholdManager();

        // Clears a single list's suggestions.
        group.MapDelete("/by-list/{shoppingListId}", async (int shoppingListId, IMediator mediator) =>
        {
            return await mediator.Send(new DeleteRecommendationsForListCommand(shoppingListId));
        })
        .WithName("DeleteRecommendationsForList")
        .WithSummary("Remove all suggestions that belong to a single shopping list.")
        .Produces(StatusCodes.Status204NoContent)
        .Produces(StatusCodes.Status404NotFound)
        .RequireAuthorization()
        .RequireHouseholdManager();

        // Moves every suggestion from one list to another. A moved suggestion whose name
        // already exists in the destination is dropped, not duplicated.
        group.MapPost("/transfer", async ([FromBody] TransferRecommendationsRequest request, IMediator mediator) =>
        {
            return await mediator.Send(new TransferRecommendationsCommand(request.FromShoppingListId!.Value, request.ToShoppingListId!.Value));
        })
        .WithName("TransferRecommendations")
        .WithSummary("Bulk-move suggestions from one list to another; duplicates in the destination are dropped.")
        .Produces<TransferRecommendationsResponse>(StatusCodes.Status200OK)
        .Produces(StatusCodes.Status400BadRequest)
        .Produces(StatusCodes.Status404NotFound)
        .WithParameterValidation()
        .RequireAuthorization()
        .RequireHouseholdManager();
    }
}
