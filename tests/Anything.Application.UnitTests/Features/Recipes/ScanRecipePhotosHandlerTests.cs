using Anything.Application.Configuration;
using Anything.Application.Features.Recipes.Commands;
using Anything.Application.Services.RecipeScanning;
using Anything.Contracts.Recipes;
using Anything.Core.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NSubstitute;
using NSubstitute.ExceptionExtensions;
using Xunit;

namespace Anything.Application.UnitTests.Features.Recipes;

public class ScanRecipePhotosHandlerTests
{
    private readonly IRecipeScanner _scanner = Substitute.For<IRecipeScanner>();

    public ScanRecipePhotosHandlerTests()
    {
        _scanner.IsConfigured.Returns(true);
        SetScanResult(new RecipeScanResponse("Boller", ["250 g mel"], ["Bag."], []));
    }

    private void SetScanResult(RecipeScanResponse? recipe) =>
        _scanner.Scan(Arg.Any<IReadOnlyList<RecipePhoto>>(), Arg.Any<CancellationToken>()).Returns(recipe);

    private static RecipePhotoUpload Photo(string contentType = "image/jpeg") =>
        new(new MemoryStream([1, 2, 3]), contentType, 3);

    private async Task<int?> Scan(int dailyLimit, params RecipePhotoUpload[] photos)
    {
        var quota = new RecipeScanQuota(
            Options.Create(new RecipeScanSettings { DailyLimitPerHousehold = dailyLimit }), TimeProvider.System);
        var handler = new ScanRecipePhotosHandler(
            _scanner, quota, Substitute.For<IHouseholdContext>(), NullLogger<ScanRecipePhotosHandler>.Instance);

        var result = await handler.Handle(
            new ScanRecipePhotosCommand(photos), TestContext.Current.CancellationToken);
        return Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode;
    }

    private Task AssertNeverScanned() =>
        _scanner.DidNotReceiveWithAnyArgs().Scan(default!, default);

    [Fact]
    public async Task Handle_ReturnsTheRecipe() =>
        Assert.Equal(StatusCodes.Status200OK, await Scan(1, Photo("image/jpeg; charset=binary"), Photo()));

    [Fact]
    public async Task Handle_WhenNotConfigured_Returns503()
    {
        _scanner.IsConfigured.Returns(false);

        Assert.Equal(StatusCodes.Status503ServiceUnavailable, await Scan(1, Photo()));
        await AssertNeverScanned();
    }

    [Fact]
    public async Task Handle_WithTooFewTooManyOrNonImageFiles_Returns400()
    {
        var tooMany = Enumerable.Range(0, ScanRecipePhotosHandler.MaxPhotos + 1).Select(_ => Photo()).ToArray();

        Assert.Equal(StatusCodes.Status400BadRequest, await Scan(1));
        Assert.Equal(StatusCodes.Status400BadRequest, await Scan(1, tooMany));
        Assert.Equal(StatusCodes.Status400BadRequest, await Scan(1, Photo(), Photo("application/pdf")));
        await AssertNeverScanned();
    }

    [Fact]
    public async Task Handle_WhenTheQuotaIsUsed_Returns429()
    {
        Assert.Equal(StatusCodes.Status429TooManyRequests, await Scan(0, Photo()));
        await AssertNeverScanned();
    }

    [Fact]
    public async Task Handle_WhenNoRecipeIsFound_Returns422()
    {
        SetScanResult(null);

        Assert.Equal(StatusCodes.Status422UnprocessableEntity, await Scan(1, Photo()));
    }

    [Fact]
    public async Task Handle_WhenTheServiceFails_Returns502()
    {
        _scanner.Scan(Arg.Any<IReadOnlyList<RecipePhoto>>(), Arg.Any<CancellationToken>())
            .ThrowsAsync(new RecipeScanException("down"));

        Assert.Equal(StatusCodes.Status502BadGateway, await Scan(1, Photo()));
    }
}
