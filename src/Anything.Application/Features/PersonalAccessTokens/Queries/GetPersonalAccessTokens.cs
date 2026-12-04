using Anything.Contracts.PersonalAccessTokens;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.EntityFrameworkCore;

namespace Anything.Application.Features.PersonalAccessTokens.Queries;

/// <summary>The caller's active tokens in the request's household, newest first.</summary>
public record GetPersonalAccessTokensQuery(int UserId) : IRequest<List<PersonalAccessTokenResponse>>;

public class GetPersonalAccessTokensHandler(
    IRepository<PersonalAccessToken> repository,
    IHouseholdContext householdContext) : IRequestHandler<GetPersonalAccessTokensQuery, List<PersonalAccessTokenResponse>>
{
    public async Task<List<PersonalAccessTokenResponse>> Handle(GetPersonalAccessTokensQuery query, CancellationToken ct = default)
    {
        return await repository.Query().AsNoTracking()
            .Where(t => t.UserId == query.UserId
                && t.HouseholdId == householdContext.HouseholdId
                && t.RevokedOn == null)
            .OrderByDescending(t => t.CreatedOn)
            .Select(t => new PersonalAccessTokenResponse(t.Id, t.Name, t.TokenPrefix, t.CreatedOn, t.LastUsedOn))
            .ToListAsync(ct);
    }
}
