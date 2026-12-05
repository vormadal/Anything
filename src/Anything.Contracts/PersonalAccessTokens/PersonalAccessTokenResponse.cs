namespace Anything.Contracts.PersonalAccessTokens;

/// <summary>
/// A token as listed back to its owner. Never carries the secret — only the
/// display prefix, so tokens can be told apart.
/// </summary>
public record PersonalAccessTokenResponse(
    int Id,
    string Name,
    string TokenPrefix,
    DateTime CreatedOn,
    DateTime? LastUsedOn);
