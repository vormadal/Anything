using Anything.Application.Features.Recipes.Commands;
using Anything.Application.Services.RecipeScanning;
using Anything.Contracts.Recipes;
using Anything.Mediator;

namespace Anything.Application.Features.Recipes.Queries;

public record GetRecipeScanConfigQuery : IRequest<RecipeScanConfigResponse>;

public class GetRecipeScanConfigHandler(IRecipeScanner scanner)
    : IRequestHandler<GetRecipeScanConfigQuery, RecipeScanConfigResponse>
{
    public Task<RecipeScanConfigResponse> Handle(GetRecipeScanConfigQuery query, CancellationToken ct = default) =>
        Task.FromResult(new RecipeScanConfigResponse(scanner.IsConfigured, ScanRecipePhotosHandler.MaxPhotos));
}
