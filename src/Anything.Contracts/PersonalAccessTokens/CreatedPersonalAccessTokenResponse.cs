namespace Anything.Contracts.PersonalAccessTokens;

/// <summary>
/// Returned once, at creation: <see cref="Token"/> is the only time the plaintext
/// secret leaves the server. Only its hash is stored.
/// </summary>
public record CreatedPersonalAccessTokenResponse(
    int Id,
    string Name,
    string TokenPrefix,
    DateTime CreatedOn,
    string Token);
