using System.Security.Cryptography;
using System.Text;
using Anything.Application.Common;

namespace Anything.Application.Features.PersonalAccessTokens;

/// <summary>
/// The shape of a personal access token: a recognisable prefix plus 256 random
/// bits. The prefix lets the authentication handler skip anything that isn't one
/// of ours without a DB lookup, and makes a leaked token easy to grep for.
/// Stored as an uppercase hex SHA-256 — a plain hash is enough because the secret
/// is high-entropy, unlike a password.
/// </summary>
public static class PersonalAccessTokenFormat
{
    public const string Prefix = "anyt_";

    /// <summary>How much of the token is safe to store and show: the prefix plus 6 random characters.</summary>
    public const int DisplayLength = 11;

    public static string Generate() => Prefix + SecureTokenGenerator.GenerateHexToken();

    public static bool LooksLikeToken(string? value) =>
        value is not null
        && value.StartsWith(Prefix, StringComparison.Ordinal)
        && value.Length == Prefix.Length + 64;

    public static string Hash(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    public static string DisplayPrefix(string token) => token[..DisplayLength];
}
