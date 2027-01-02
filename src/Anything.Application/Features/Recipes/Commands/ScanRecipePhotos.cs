using Anything.Application.Common;
using Anything.Application.Services.RecipeScanning;
using Anything.Core.Services;
using Anything.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace Anything.Application.Features.Recipes.Commands;

public record RecipePhotoUpload(Stream Content, string ContentType, long ContentLength);

/// <summary>Reads a recipe from photos for the user to review. Saves nothing, neither photos nor recipe.</summary>
public record ScanRecipePhotosCommand(IReadOnlyList<RecipePhotoUpload> Photos) : IRequest<IResult>;

public class ScanRecipePhotosHandler(
    IRecipeScanner scanner,
    RecipeScanQuota quota,
    IHouseholdContext householdContext,
    ILogger<ScanRecipePhotosHandler> logger) : IRequestHandler<ScanRecipePhotosCommand, IResult>
{
    public const int MaxPhotos = 4;

    private const string NotConfigured = "Reading recipes from photos is not configured on this server.";
    private const string NoRecipeFound = "No recipe could be read from the photos.";
    private const string LimitReached = "The household has used all its photo scans for today.";
    private const string ServiceFailed = "The recipe scanning service failed.";

    public async Task<IResult> Handle(ScanRecipePhotosCommand command, CancellationToken ct = default)
    {
        if (!scanner.IsConfigured)
            return Results.Problem(NotConfigured, statusCode: StatusCodes.Status503ServiceUnavailable);

        if (Validate(command.Photos) is { } error)
            return error;

        if (!quota.TryUse(householdContext.HouseholdId))
            return Results.Problem(LimitReached, statusCode: StatusCodes.Status429TooManyRequests);

        var photos = new List<RecipePhoto>();
        foreach (var upload in command.Photos)
            photos.Add(await ReadPhoto(upload, ct));

        try
        {
            var recipe = await scanner.Scan(photos, ct);
            return recipe is null ? Results.UnprocessableEntity(NoRecipeFound) : Results.Ok(recipe);
        }
        catch (RecipeScanException ex)
        {
            logger.LogWarning(ex, "Recipe photo scan failed");
            return Results.Problem(ServiceFailed, statusCode: StatusCodes.Status502BadGateway);
        }
    }

    private static IResult? Validate(IReadOnlyList<RecipePhotoUpload> photos)
    {
        if (photos.Count is 0 or > MaxPhotos)
            return Results.BadRequest($"Send between 1 and {MaxPhotos} photos.");

        return photos
            .Select(p => UploadValidation.ValidateFileSize(p.ContentLength)
                ?? UploadValidation.ValidateImageContentType(p.ContentType))
            .FirstOrDefault(e => e is not null);
    }

    private static async Task<RecipePhoto> ReadPhoto(RecipePhotoUpload upload, CancellationToken ct)
    {
        using var buffer = new MemoryStream();
        await upload.Content.CopyToAsync(buffer, ct);
        // Validation compares only the media type, so drop any "; charset=..." here too.
        var mediaType = upload.ContentType.Split(';')[0].Trim().ToLowerInvariant();
        return new RecipePhoto(buffer.ToArray(), mediaType);
    }
}
