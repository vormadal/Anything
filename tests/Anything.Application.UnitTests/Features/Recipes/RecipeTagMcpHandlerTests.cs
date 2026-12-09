using Anything.Application.Features.Recipes.Commands;
using Anything.Application.Features.Recipes.Queries;
using Anything.Application.UnitTests.Helpers;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using NSubstitute;
using Xunit;

namespace Anything.Application.UnitTests.Features.Recipes;

public class GetRecipeTagOverviewHandlerTests
{
    private readonly IRepository<Recipe> _recipeRepo = Substitute.For<IRepository<Recipe>>();
    private readonly IRepository<RecipeIngredient> _ingredientRepo = Substitute.For<IRepository<RecipeIngredient>>();
    private readonly IRepository<RecipeTag> _tagRepo = Substitute.For<IRepository<RecipeTag>>();
    private readonly IHouseholdContext _householdContext = Substitute.For<IHouseholdContext>();

    public GetRecipeTagOverviewHandlerTests()
    {
        _householdContext.HouseholdId.Returns(1);
        _recipeRepo.Query().Returns(new[]
        {
            new Recipe { Id = 1, HouseholdId = 1, Name = "Soup" },
            new Recipe { Id = 2, HouseholdId = 1, Name = "Bread" },
            new Recipe { Id = 3, HouseholdId = 2, Name = "Theirs" },
        }.AsAsyncQueryable());
        _ingredientRepo.Query().Returns(new[]
        {
            new RecipeIngredient { Id = 1, RecipeId = 1, Name = "Water", SortOrder = 0 },
            new RecipeIngredient { Id = 2, RecipeId = 1, Name = "Salt", SortOrder = 1 },
        }.AsAsyncQueryable());
        _tagRepo.Query().Returns(new[]
        {
            new RecipeTag { Id = 1, RecipeId = 1, Name = "warm" },
            new RecipeTag { Id = 2, RecipeId = 1, Name = "Warm" },
            new RecipeTag { Id = 3, RecipeId = 3, Name = "warm" },
        }.AsAsyncQueryable());
    }

    private Task<List<RecipeTagOverview>> Run(GetRecipeTagOverviewQuery query) =>
        new GetRecipeTagOverviewHandler(_recipeRepo, _ingredientRepo, _tagRepo, _householdContext)
            .Handle(query, TestContext.Current.CancellationToken);

    [Fact]
    public async Task Handle_ReturnsHouseholdRecipesAlphabeticallyWithIngredientsAndDedupedTags()
    {
        var result = await Run(new GetRecipeTagOverviewQuery());

        Assert.Equal(["Bread", "Soup"], result.Select(r => r.Name));
        var soup = result[1];
        Assert.Equal(1, soup.Id);
        Assert.Equal(["Water", "Salt"], soup.Ingredients);
        Assert.Single(soup.Tags);
    }

    [Fact]
    public async Task Handle_UntaggedOnly_ReturnsRecipesWithoutTags()
    {
        var result = await Run(new GetRecipeTagOverviewQuery(UntaggedOnly: true));

        Assert.Equal([2], result.Select(r => r.Id));
    }

    [Fact]
    public async Task Handle_TagFilter_MatchesCaseInsensitively()
    {
        var result = await Run(new GetRecipeTagOverviewQuery(Tag: " WARM "));

        Assert.Equal([1], result.Select(r => r.Id));
    }
}

public class SetRecipeTagsHandlerTests
{
    private readonly IRepository<Recipe> _recipeRepo = Substitute.For<IRepository<Recipe>>();
    private readonly IRepository<RecipeTag> _tagRepo = Substitute.For<IRepository<RecipeTag>>();
    private readonly IHouseholdContext _householdContext = Substitute.For<IHouseholdContext>();
    private readonly IUnitOfWork _unitOfWork = Substitute.For<IUnitOfWork>();
    private readonly TimeProvider _timeProvider = Substitute.For<TimeProvider>();
    private readonly RecipeTag _old = new() { Id = 1, RecipeId = 1, Name = "Old" };
    private readonly RecipeTag _keep = new() { Id = 2, RecipeId = 1, Name = "keep" };
    private readonly RecipeTag _keepDuplicate = new() { Id = 3, RecipeId = 1, Name = "KEEP" };

    public SetRecipeTagsHandlerTests()
    {
        _householdContext.HouseholdId.Returns(1);
        _timeProvider.GetUtcNow().Returns(new DateTimeOffset(2026, 5, 1, 12, 0, 0, TimeSpan.Zero));
        _recipeRepo.Query().Returns(new[]
        {
            new Recipe { Id = 1, HouseholdId = 1, Name = "Soup" },
            new Recipe { Id = 2, HouseholdId = 1, Name = "Bread" },
            new Recipe { Id = 3, HouseholdId = 1, Name = "Gone", DeletedOn = DateTime.UtcNow },
            new Recipe { Id = 4, HouseholdId = 2, Name = "Theirs" },
        }.AsAsyncQueryable());
        _tagRepo.Query().Returns(new[] { _old, _keep, _keepDuplicate }.AsAsyncQueryable());
    }

    private Task<SetRecipeTagsResult> Run(bool replace, params (int Recipe, string[] Tags)[] assignments) =>
        new SetRecipeTagsHandler(_recipeRepo, _tagRepo, _householdContext, _unitOfWork, _timeProvider)
            .Handle(new SetRecipeTagsCommand(
                assignments.Select(a => new RecipeTagAssignment(a.Recipe, a.Tags)).ToList(), replace),
                TestContext.Current.CancellationToken);

    [Fact]
    public async Task Handle_Replace_LeavesExactlyTheGivenTags()
    {
        var result = await Run(true, (1, ["Keep", " New ", ""]));

        Assert.Equal(1, result.Updated);
        Assert.NotNull(_old.DeletedOn);
        Assert.Null(_keep.DeletedOn);
        Assert.Equal("Keep", _keep.Name);
        Assert.NotNull(_keepDuplicate.DeletedOn);
        _tagRepo.Received(1).Add(Arg.Is<RecipeTag>(t => t.RecipeId == 1 && t.Name == "New"));
        await _unitOfWork.Received(1).SaveChanges(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_Add_KeepsExistingTags()
    {
        var result = await Run(false, (1, ["New"]), (2, ["New"]));

        Assert.Equal(2, result.Updated);
        Assert.Null(_old.DeletedOn);
        _tagRepo.Received(2).Add(Arg.Is<RecipeTag>(t => t.Name == "New"));
    }

    [Fact]
    public async Task Handle_WhenNothingChanges_DoesNotSave()
    {
        var result = await Run(false, (1, ["Old"]));

        Assert.Equal(0, result.Updated);
        Assert.Equal(1, result.Unchanged);
        await _unitOfWork.DidNotReceive().SaveChanges(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_ReportsUnknownAndInvalidRecipesAndSavesTheRest()
    {
        var result = await Run(false, (2, [new string('x', 51)]), (3, ["a"]), (4, ["a"]), (99, ["a"]), (1, ["New"]));

        Assert.Equal(1, result.Updated);
        Assert.Equal([3, 4, 99], result.UnknownRecipeIds);
        Assert.Equal([2], result.InvalidTagRecipeIds);
        _tagRepo.Received(1).Add(Arg.Any<RecipeTag>());
    }
}
