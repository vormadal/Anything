namespace Anything.API.Authentication;

public static class PersonalAccessTokenDefaults
{
    public const string AuthenticationScheme = "PersonalAccessToken";

    /// <summary>
    /// The policy scheme registered as the app's default. It forwards to
    /// <see cref="AuthenticationScheme"/> under <see cref="McpPath"/> and to JWT
    /// bearer everywhere else, so a personal access token is never accepted on
    /// <c>/api</c> and the browser's JWT is never accepted on <c>/mcp</c>.
    /// </summary>
    public const string SelectorScheme = "JwtOrPersonalAccessToken";

    /// <summary>Carries the household a token is bound to; read by <c>HouseholdMiddleware</c>.</summary>
    public const string HouseholdIdClaim = "household_id";

    public const string McpPath = "/mcp";
}
