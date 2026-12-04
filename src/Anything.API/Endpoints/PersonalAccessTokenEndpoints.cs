using System.Security.Claims;
using Anything.API.Authorization;
using Anything.Application.Features.PersonalAccessTokens.Commands;
using Anything.Application.Features.PersonalAccessTokens.Queries;
using Anything.Contracts.PersonalAccessTokens;
using Anything.Mediator;

namespace Anything.API.Endpoints;

/// <summary>
/// Personal access tokens for the MCP endpoint. Reached with the browser's JWT
/// only — a token itself is never accepted under <c>/api</c>, so a leaked token
/// can't mint more tokens.
/// </summary>
public static class PersonalAccessTokenEndpoints
{
    public static void MapPersonalAccessTokenEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/personal-access-tokens");

        group.MapGet("/", async (ClaimsPrincipal user, IMediator mediator) =>
        {
            if (!TryGetUserId(user, out var userId))
                return Results.Unauthorized();

            return Results.Ok(await mediator.Send(new GetPersonalAccessTokensQuery(userId)));
        })
        .WithName("GetPersonalAccessTokens")
        .WithSummary("List your active MCP access tokens in this household (never includes the secret).")
        .Produces<List<PersonalAccessTokenResponse>>()
        .RequireAuthorization();

        // Manager-only: today a token's only use is the MCP categorization tools,
        // which write household configuration (the same gate as the suggestion endpoints).
        group.MapPost("/", async (CreatePersonalAccessTokenRequest request, ClaimsPrincipal user, IMediator mediator) =>
        {
            if (!TryGetUserId(user, out var userId))
                return Results.Unauthorized();

            return await mediator.Send(new CreatePersonalAccessTokenCommand(userId, request.Name));
        })
        .WithName("CreatePersonalAccessToken")
        .WithSummary("Create an MCP access token bound to you and this household. The token is returned only once.")
        .Produces<CreatedPersonalAccessTokenResponse>(StatusCodes.Status201Created)
        .Produces(StatusCodes.Status409Conflict)
        .WithParameterValidation()
        .RequireAuthorization()
        .RequireHouseholdManager();

        group.MapDelete("/{id}", async (int id, ClaimsPrincipal user, IMediator mediator) =>
        {
            if (!TryGetUserId(user, out var userId))
                return Results.Unauthorized();

            return await mediator.Send(new RevokePersonalAccessTokenCommand(userId, id));
        })
        .WithName("RevokePersonalAccessToken")
        .WithSummary("Revoke one of your MCP access tokens.")
        .Produces(StatusCodes.Status204NoContent)
        .Produces(StatusCodes.Status404NotFound)
        .RequireAuthorization();
    }

    private static bool TryGetUserId(ClaimsPrincipal user, out int userId) =>
        int.TryParse(user.FindFirst(ClaimTypes.NameIdentifier)?.Value, out userId);
}
