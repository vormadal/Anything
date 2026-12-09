using Anything.Application.Features.Recipes.Commands;
using Anything.Application.Features.Recipes.Queries;
using Anything.Application.UnitTests.Helpers;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using NSubstitute;
using Xunit;

namespace Anything.Application.UnitTests.Features.Recipes;

public class GetRecipeOverviewHandlerTests
{
    private readonly IRepository<Recipe> _recipeRepo = Substitute.For<IRepository<Recipe>>();
    private readonly IRepository<RecipeIngredient> _ingredientRepo = Substitute.For<IRepository<RecipeIngredient>>();
    private readonly IRepository<RecipeStep> _stepRepo = Substitute.For<IRepository<RecipeStep>>();
    private readonly IRepository<RecipeTag> _tagRepo = Substitute.For<IRepository<RecipeTag>>();
    private readonly IHouseholdContext _householdContext = Substitute.For<IHouseholdContext>();

    public GetRecipeOverviewHandlerTests()
    {
        _householdContext.HouseholdId.Returns(1);
        _recipeRepo.Query().Returns(new[]
        {
            new Recipe { Id = 1, HouseholdId = 1, Name = "Soup", Notes = "Hearty", CookTimeMinutes = 30, Servings = 4 },
            new Recipe { Id = 2, HouseholdId = 1, Name = "Bread" },
            new Recipe { Id = 3, HouseholdId = 2, Name = "Theirs" },
        }.AsAsyncQueryable());
        _ingredientRepo.Query().Returns(new[]
        {
            new RecipeIngredient { Id = 2, RecipeId = 1, Name = "Salt", SortOrder = 1 },
            new RecipeIngredient { Id = 1, RecipeId = 1, Name = "Water", Amount = 1.5m, Unit = "l", SortOrder = 0 },
        }.AsAsyncQueryable());
        _stepRepo.Query().Returns(new[]
        {
            new RecipeStep { Id = 2, RecipeId = 1, Order = 2, Text = "Season" },
            new RecipeStep { Id = 1, RecipeId = 1, Order = 1, Text = "Boil" },
        }.AsAsyncQueryable());
        _tagRepo.Query().Returns(new[]
        {
            new RecipeTag { Id = 1, RecipeId = 1, Name = "warm" },
            new RecipeTag { Id = 2, RecipeId = 1, Name = "Warm" },
            new RecipeTag { Id = 3, RecipeId = 3, Name = "warm" },
        }.AsAsyncQueryable());
    }

    private Task<List<RecipeOverview>> Run(GetRecipeOverviewQuery query) =>
        new GetRecipeOverviewHandler(_recipeRepo, _ingredientRepo, _stepRepo, _tagRepo, _householdContext)
            .Handle(query, TestContext.Current.CancellationToken);

    [Fact]
    public async Task Handle_ReturnsHouseholdRecipesAlphabeticallyWithDetails()
    {
        var result = await Run(new GetRecipeOverviewQuery());

        Assert.Equal(["Bread", "Soup"], result.Select(r => r.Name));
        var soup = result[1];
        Assert.Equal("Hearty", soup.Notes);
        Assert.Equal(30, soup.CookTimeMinutes);
        Assert.Equal(["Water", "Salt"], soup.Ingredients.Select(i => i.Name));
        Assert.Equal(1.5m, soup.Ingredients[0].Amount);
        Assert.Single(soup.Tags);
        Assert.Empty(soup.Steps);
    }

    [Fact]
    public async Task Handle_IncludeSteps_ReturnsStepsInOrder()
    {
        var result = await Run(new GetRecipeOverviewQuery(RecipeId: 1, IncludeSteps: true));

        var soup = Assert.Single(result);
        Assert.Equal(["Boil", "Season"], soup.Steps);
    }

    [Fact]
    public async Task Handle_RecipeFromOtherHousehold_IsNotReturned()
    {
        Assert.Empty(await Run(new GetRecipeOverviewQuery(RecipeId: 3)));
    }

    [Fact]
    public async Task Handle_UntaggedOnly_ReturnsRecipesWithoutTags()
    {
        var result = await Run(new GetRecipeOverviewQuery(UntaggedOnly: true));

        Assert.Equal([2], result.Select(r => r.Id));
    }

    [Fact]
    public async Task Handle_TagFilter_MatchesCaseInsensitively()
    {
        var result = await Run(new GetRecipeOverviewQuery(Tag: " WARM "));

        Assert.Equal([1], result.Select(r => r.Id));
    }
}

public class ChangeRecipeTagsHandlerTests
{
    private readonly IRepository<Recipe> _recipeRepo = Substitute.For<IRepository<Recipe>>();
    private readonly IRepository<RecipeTag> _tagRepo = Substitute.For<IRepository<RecipeTag>>();
    private readonly IHouseholdContext _householdContext = Substitute.For<IHouseholdContext>();
    private readonly IUnitOfWork _unitOfWork = Substitute.For<IUnitOfWork>();
    private readonly TimeProvider _timeProvider = Substitute.For<TimeProvider>();
    private readonly RecipeTag _old = new() { Id = 1, RecipeId = 1, Name = "Old" };
    private readonly RecipeTag _keep = new() { Id = 2, RecipeId = 1, Name = "keep" };
    private readonly RecipeTag _keepDuplicate = new() { Id = 3, RecipeId = 1, Name = "KEEP" };

    public ChangeRecipeTagsHandlerTests()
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

    private Task<ChangeRecipeTagsResult> Run(RecipeTagChangeMode mode, params (int Recipe, string[] Tags)[] changes) =>
        new ChangeRecipeTagsHandler(_recipeRepo, _tagRepo, _householdContext, _unitOfWork, _timeProvider)
            .Handle(new ChangeRecipeTagsCommand(
                changes.Select(c => new RecipeTagChange(c.Recipe, c.Tags)).ToList(), mode),
                TestContext.Current.CancellationToken);

    [Fact]
    public async Task Add_AddsMissingTagsAndKeepsTheRest()
    {
        var result = await Run(RecipeTagChangeMode.Add, (1, [" New ", "", "new"]), (2, ["New"]));

        Assert.Equal(2, result.Updated);
        Assert.Null(_old.DeletedOn);
        _tagRepo.Received(1).Add(Arg.Is<RecipeTag>(t => t.RecipeId == 1 && t.Name == "New"));
        _tagRepo.Received(1).Add(Arg.Is<RecipeTag>(t => t.RecipeId == 2 && t.Name == "New"));
        await _unitOfWork.Received(1).SaveChanges(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Add_ExistingTagWithOtherCasing_TakesTheGivenSpelling()
    {
        var result = await Run(RecipeTagChangeMode.Add, (1, ["OLD"]));

        Assert.Equal(1, result.Updated);
        Assert.Equal("OLD", _old.Name);
        _tagRepo.DidNotReceive().Add(Arg.Any<RecipeTag>());
    }

    [Fact]
    public async Task Add_WhenNothingChanges_DoesNotSave()
    {
        var result = await Run(RecipeTagChangeMode.Add, (1, ["Old"]));

        Assert.Equal(0, result.Updated);
        Assert.Equal(1, result.Unchanged);
        await _unitOfWork.DidNotReceive().SaveChanges(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Add_ReportsUnknownAndInvalidRecipesAndSavesTheRest()
    {
        var result = await Run(RecipeTagChangeMode.Add, (2, [new string('x', 51)]), (3, ["a"]), (4, ["a"]), (99, ["a"]), (1, ["New"]));

        Assert.Equal(1, result.Updated);
        Assert.Equal([3, 4, 99], result.UnknownRecipeIds);
        Assert.Equal([2], result.InvalidTagRecipeIds);
        _tagRepo.Received(1).Add(Arg.Any<RecipeTag>());
    }

    [Fact]
    public async Task Remove_RemovesEverySpellingAndKeepsOtherTags()
    {
        var result = await Run(RecipeTagChangeMode.Remove, (1, ["Keep"]));

        Assert.Equal(1, result.Updated);
        Assert.NotNull(_keep.DeletedOn);
        Assert.NotNull(_keepDuplicate.DeletedOn);
        Assert.Null(_old.DeletedOn);
        await _unitOfWork.Received(1).SaveChanges(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Remove_TagTheRecipeDoesNotHave_IsUnchanged()
    {
        var result = await Run(RecipeTagChangeMode.Remove, (2, ["Old"]));

        Assert.Equal(0, result.Updated);
        Assert.Equal(1, result.Unchanged);
        Assert.Null(_old.DeletedOn);
        await _unitOfWork.DidNotReceive().SaveChanges(Arg.Any<CancellationToken>());
    }
}
