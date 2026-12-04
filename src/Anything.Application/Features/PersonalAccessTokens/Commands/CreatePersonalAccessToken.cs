using Anything.Contracts.PersonalAccessTokens;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.PersonalAccessTokens.Commands;

/// <summary>
/// Creates a token for <paramref name="UserId"/> bound to the request's household.
/// </summary>
public record CreatePersonalAccessTokenCommand(int UserId, string Name) : IRequest<IResult>;

public class CreatePersonalAccessTokenHandler(
    IRepository<PersonalAccessToken> repository,
    IHouseholdContext householdContext,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider) : IRequestHandler<CreatePersonalAccessTokenCommand, IResult>
{
    /// <summary>Active tokens per user per household. A handful of devices is plenty; more is a smell.</summary>
    public const int MaxActiveTokens = 10;

    public async Task<IResult> Handle(CreatePersonalAccessTokenCommand command, CancellationToken ct = default)
    {
        var activeCount = await repository.Query()
            .CountAsync(t => t.UserId == command.UserId
                && t.HouseholdId == householdContext.HouseholdId
                && t.RevokedOn == null, ct);

        if (activeCount >= MaxActiveTokens)
            return Results.Conflict($"You already have {MaxActiveTokens} active tokens in this household. Revoke one first.");

        var token = PersonalAccessTokenFormat.Generate();
        var entity = new PersonalAccessToken
        {
            UserId = command.UserId,
            HouseholdId = householdContext.HouseholdId,
            Name = command.Name.Trim(),
            TokenHash = PersonalAccessTokenFormat.Hash(token),
            TokenPrefix = PersonalAccessTokenFormat.DisplayPrefix(token),
            CreatedOn = timeProvider.GetUtcNow().UtcDateTime,
        };

        repository.Add(entity);
        await unitOfWork.SaveChanges(ct);

        return Results.Created(
            $"/api/personal-access-tokens/{entity.Id}",
            new CreatedPersonalAccessTokenResponse(entity.Id, entity.Name, entity.TokenPrefix, entity.CreatedOn, token));
    }
}
