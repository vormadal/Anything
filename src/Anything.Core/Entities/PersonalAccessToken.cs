namespace Anything.Core.Entities;

/// <summary>
/// A long-lived bearer credential a user creates for an external client — today
/// only the MCP endpoint (a Claude custom connector sends it as a request header).
/// <para>
/// A token is bound to one user <b>and</b> one household: the household is what an
/// MCP client would otherwise have no way to send (there is no
/// <c>X-Household-Id</c> header on a connector), and binding it at creation time
/// means every tool call is unambiguous about which household it touches.
/// </para>
/// <para>
/// Only a SHA-256 hash of the secret is stored; the plaintext is shown once, at
/// creation. Revoking sets <see cref="RevokedOn"/> — the row is kept so the token
/// list can still show what existed and when it was last used.
/// </para>
/// </summary>
public class PersonalAccessToken
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public int HouseholdId { get; set; }

    /// <summary>User-chosen label, e.g. "Claude on my phone".</summary>
    public required string Name { get; set; }

    /// <summary>Uppercase hex SHA-256 of the full token. Unique; the lookup key.</summary>
    public required string TokenHash { get; set; }

    /// <summary>The first characters of the token, safe to display so the user can tell tokens apart.</summary>
    public required string TokenPrefix { get; set; }

    public DateTime CreatedOn { get; set; }

    /// <summary>Updated at most hourly, so authentication doesn't write on every request.</summary>
    public DateTime? LastUsedOn { get; set; }

    public DateTime? RevokedOn { get; set; }
}
