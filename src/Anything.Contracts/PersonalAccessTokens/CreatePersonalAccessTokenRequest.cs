using System.ComponentModel.DataAnnotations;

namespace Anything.Contracts.PersonalAccessTokens;

/// <summary>Creates a token for the caller in the household of the request.</summary>
public record CreatePersonalAccessTokenRequest(
    [Required, StringLength(100, MinimumLength = 1)] string Name);
