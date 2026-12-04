using Anything.Application.Features.PersonalAccessTokens;
using Xunit;

namespace Anything.Application.UnitTests.Features.PersonalAccessTokens;

public class PersonalAccessTokenFormatTests
{
    [Fact]
    public void Generate_ProducesRecognisableUniqueTokens()
    {
        var first = PersonalAccessTokenFormat.Generate();
        var second = PersonalAccessTokenFormat.Generate();

        Assert.True(PersonalAccessTokenFormat.LooksLikeToken(first));
        Assert.NotEqual(first, second);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("anyt_tooshort")]
    [InlineData("eyJhbGciOiJIUzI1NiJ9.e30.signature")]
    public void LooksLikeToken_RejectsOtherValues(string? value) =>
        Assert.False(PersonalAccessTokenFormat.LooksLikeToken(value));

    [Fact]
    public void Hash_IsStableAndFitsTheColumn()
    {
        var token = PersonalAccessTokenFormat.Generate();

        Assert.Equal(PersonalAccessTokenFormat.Hash(token), PersonalAccessTokenFormat.Hash(token));
        Assert.Equal(64, PersonalAccessTokenFormat.Hash(token).Length);
    }

    [Fact]
    public void DisplayPrefix_IsTheStartOfTheToken()
    {
        var token = PersonalAccessTokenFormat.Generate();

        var prefix = PersonalAccessTokenFormat.DisplayPrefix(token);

        Assert.StartsWith(PersonalAccessTokenFormat.Prefix, prefix);
        Assert.StartsWith(prefix, token);
        Assert.Equal(PersonalAccessTokenFormat.DisplayLength, prefix.Length);
    }
}
