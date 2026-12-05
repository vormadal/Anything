using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.PersonalAccessTokens.Commands;

/// <summary>
/// Revokes one of the caller's own tokens. Scoped by user, not household, so a
/// token can still be revoked after its owner leaves the household it was bound to.
/// </summary>
public record RevokePersonalAccessTokenCommand(int UserId, int Id) : IRequest<IResult>;

public class RevokePersonalAccessTokenHandler(
    IRepository<PersonalAccessToken> repository,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider) : IRequestHandler<RevokePersonalAccessTokenCommand, IResult>
{
    public async Task<IResult> Handle(RevokePersonalAccessTokenCommand command, CancellationToken ct = default)
    {
        var token = await repository.Query()
            .FirstOrDefaultAsync(t => t.Id == command.Id && t.UserId == command.UserId && t.RevokedOn == null, ct);

        if (token is null)
            return Results.NotFound("Token not found.");

        token.RevokedOn = timeProvider.GetUtcNow().UtcDateTime;
        await unitOfWork.SaveChanges(ct);
        return Results.NoContent();
    }
}
