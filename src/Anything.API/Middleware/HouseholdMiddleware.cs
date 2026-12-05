using System.Security.Claims;
using Anything.API.Authentication;
using Anything.API.Authorization;
using Anything.Application.Services;
using Anything.Core.Entities;
using Anything.Core.Repositories;

namespace Anything.API.Middleware;

public class HouseholdMiddleware(RequestDelegate next)
{
    private const string HouseholdIdHeader = "X-Household-Id";

    private static readonly string[] ExemptPrefixes =
    [
        "/api/auth",
        "/api/households",
        "/api/events",
        "/api/shared",
        "/swagger"
    ];

    public async Task InvokeAsync(HttpContext context)
    {
        if (IsExemptPath(context.Request.Path))
        {
            await next(context);
            return;
        }

        if (!context.User.Identity?.IsAuthenticated ?? true)
        {
            await next(context);
            return;
        }

        if (!TryResolveHouseholdId(context, out var householdId))
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            await context.Response.WriteAsJsonAsync(new { error = $"Missing or invalid {HouseholdIdHeader} header." });
            return;
        }

        var userIdClaim = context.User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (userIdClaim is null || !int.TryParse(userIdClaim, out var userId))
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }

        var memberRepository = context.RequestServices.GetRequiredService<IRepository<HouseholdMember>>();
        var householdRepository = context.RequestServices.GetRequiredService<IRepository<Household>>();

        var member = await HouseholdMembershipLookup.FindMembership(
            memberRepository, householdRepository, householdId, userId, context.RequestAborted);

        if (member is null)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new { error = "You are not a member of this household." });
            return;
        }

        var householdContext = context.RequestServices.GetRequiredService<HouseholdContext>();
        householdContext.HouseholdId = householdId;
        householdContext.Role = member.Role;

        await next(context);
    }

    /// <summary>
    /// A personal access token carries its household as a claim and the header is
    /// ignored — an MCP client can't send one, and letting it would let a token
    /// bound to one household reach another the same user belongs to. Everyone
    /// else (the browser's JWT) uses the header. Membership is checked either way.
    /// </summary>
    private static bool TryResolveHouseholdId(HttpContext context, out int householdId)
    {
        var claim = context.User.FindFirst(PersonalAccessTokenDefaults.HouseholdIdClaim);
        if (claim is not null)
            return int.TryParse(claim.Value, out householdId);

        householdId = 0;
        return context.Request.Headers.TryGetValue(HouseholdIdHeader, out var headerValue)
            && int.TryParse(headerValue, out householdId);
    }

    private static bool IsExemptPath(PathString path)
    {
        foreach (var prefix in ExemptPrefixes)
        {
            if (path.StartsWithSegments(prefix))
                return true;
        }

        return false;
    }
}
