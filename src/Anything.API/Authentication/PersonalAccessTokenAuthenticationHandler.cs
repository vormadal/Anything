using System.Security.Claims;
using System.Text.Encodings.Web;
using Anything.Application.Features.PersonalAccessTokens;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Anything.API.Authentication;

/// <summary>
/// Authenticates <c>Authorization: Bearer anyt_…</c> against the hashed
/// <see cref="PersonalAccessToken"/> table. Only reached for <c>/mcp</c> — see
/// <see cref="PersonalAccessTokenDefaults.SelectorScheme"/>.
/// <para>
/// Produces the same user claims as the JWT (so role checks behave identically)
/// plus <see cref="PersonalAccessTokenDefaults.HouseholdIdClaim"/>. Household
/// <i>membership</i> is still checked per request by <c>HouseholdMiddleware</c>,
/// so removing someone from a household stops their tokens for it immediately,
/// without touching the token rows.
/// </para>
/// </summary>
public class PersonalAccessTokenAuthenticationHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder,
    IRepository<PersonalAccessToken> tokenRepository,
    IRepository<User> userRepository,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    private const string BearerPrefix = "Bearer ";
    private static readonly TimeSpan LastUsedResolution = TimeSpan.FromHours(1);

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        string? header = Request.Headers.Authorization;
        if (header is null || !header.StartsWith(BearerPrefix, StringComparison.OrdinalIgnoreCase))
            return AuthenticateResult.NoResult();

        var token = header[BearerPrefix.Length..].Trim();
        if (!PersonalAccessTokenFormat.LooksLikeToken(token))
            return AuthenticateResult.Fail("Not a personal access token.");

        var hash = PersonalAccessTokenFormat.Hash(token);
        var ct = Context.RequestAborted;

        var entity = await tokenRepository.Query()
            .FirstOrDefaultAsync(t => t.TokenHash == hash && t.RevokedOn == null, ct);
        if (entity is null)
            return AuthenticateResult.Fail("Unknown or revoked token.");

        var user = await userRepository.Query().AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == entity.UserId && u.DeletedOn == null, ct);
        if (user is null)
            return AuthenticateResult.Fail("Token owner no longer exists.");

        var now = timeProvider.GetUtcNow().UtcDateTime;
        if (entity.LastUsedOn is null || now - entity.LastUsedOn.Value > LastUsedResolution)
        {
            entity.LastUsedOn = now;
            await unitOfWork.SaveChanges(ct);
        }

        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Email, user.Email),
            new Claim(ClaimTypes.Name, user.Name),
            new Claim(ClaimTypes.Role, user.Role),
            new Claim(PersonalAccessTokenDefaults.HouseholdIdClaim, entity.HouseholdId.ToString()),
        };
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, Scheme.Name));
        return AuthenticateResult.Success(new AuthenticationTicket(principal, Scheme.Name));
    }
}
