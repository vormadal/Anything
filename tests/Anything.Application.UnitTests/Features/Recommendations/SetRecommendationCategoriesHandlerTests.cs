using Anything.Application.Features.Recommendations.Commands;
using Anything.Application.UnitTests.Helpers;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using NSubstitute;
using Xunit;

namespace Anything.Application.UnitTests.Features.Recommendations;

public class SetRecommendationCategoriesHandlerTests
{
    private const int HouseholdId = 1;
    private const int OtherHouseholdId = 2;

    private readonly IRepository<ShoppingListRecommendation> _repo = Substitute.For<IRepository<ShoppingListRecommendation>>();
    private readonly IRepository<SuggestionCategory> _categoryRepo = Substitute.For<IRepository<SuggestionCategory>>();
    private readonly IUnitOfWork _unitOfWork = Substitute.For<IUnitOfWork>();
    private readonly TimeProvider _timeProvider = Substitute.For<TimeProvider>();
    private readonly IHouseholdContext _householdContext = Substitute.For<IHouseholdContext>();
    private readonly List<ShoppingListRecommendation> _recommendations;

    public SetRecommendationCategoriesHandlerTests()
    {
        _householdContext.HouseholdId.Returns(HouseholdId);
        _timeProvider.GetUtcNow().Returns(new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero));

        _recommendations =
        [
            new() { Id = 10, HouseholdId = HouseholdId, Name = "Milk" },
            new() { Id = 11, HouseholdId = HouseholdId, Name = "Bread", CategoryId = 101 },
            new() { Id = 20, HouseholdId = OtherHouseholdId, Name = "Apples" },
        ];
        _repo.Query().Returns(_recommendations.AsAsyncQueryable());

        _categoryRepo.Query().Returns(new List<SuggestionCategory>
        {
            new() { Id = 100, HouseholdId = HouseholdId, Name = "Dairy" },
            new() { Id = 101, HouseholdId = HouseholdId, Name = "Bakery" },
            new() { Id = 102, HouseholdId = HouseholdId, Name = "Gone", DeletedOn = DateTime.UtcNow },
            new() { Id = 200, HouseholdId = OtherHouseholdId, Name = "Theirs" },
        }.AsAsyncQueryable());
    }

    private SetRecommendationCategoriesHandler CreateHandler() =>
        new(_repo, _categoryRepo, _householdContext, _unitOfWork, _timeProvider);

    private static SetRecommendationCategoriesCommand Command(params (int Item, int? Category)[] pairs) =>
        new(pairs.Select(p => new RecommendationCategoryAssignment(p.Item, p.Category)).ToList());

    [Fact]
    public async Task Handle_AssignsCategoryAndSaves()
    {
        var result = await CreateHandler().Handle(Command((10, 100)), TestContext.Current.CancellationToken);

        Assert.Equal(1, result.Updated);
        Assert.Equal(100, _recommendations[0].CategoryId);
        Assert.NotNull(_recommendations[0].ModifiedOn);
        await _unitOfWork.Received(1).SaveChanges(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_CountsAlreadyCorrectAsUnchanged_AndDoesNotSave()
    {
        var result = await CreateHandler().Handle(Command((11, 101)), TestContext.Current.CancellationToken);

        Assert.Equal(0, result.Updated);
        Assert.Equal(1, result.Unchanged);
        await _unitOfWork.DidNotReceive().SaveChanges(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_NullCategory_ClearsIt()
    {
        var result = await CreateHandler().Handle(Command((11, null)), TestContext.Current.CancellationToken);

        Assert.Equal(1, result.Updated);
        Assert.Null(_recommendations[1].CategoryId);
    }

    [Fact]
    public async Task Handle_ReportsItemsOfOtherHouseholdsAsUnknown()
    {
        var result = await CreateHandler().Handle(Command((20, 100), (999, 100)), TestContext.Current.CancellationToken);

        Assert.Equal(0, result.Updated);
        Assert.Equal(new[] { 20, 999 }, result.UnknownRecommendationIds);
        Assert.Null(_recommendations[2].CategoryId);
    }

    [Fact]
    public async Task Handle_SkipsDeletedAndForeignCategories_ButSavesTheRest()
    {
        var result = await CreateHandler().Handle(Command((10, 102), (11, 200)), TestContext.Current.CancellationToken);

        Assert.Equal(0, result.Updated);
        Assert.Equal(new[] { 102, 200 }, result.UnknownCategoryIds);
        Assert.Null(_recommendations[0].CategoryId);
        Assert.Equal(101, _recommendations[1].CategoryId);
    }

    [Fact]
    public async Task Handle_RepeatedItem_LastAssignmentWins()
    {
        var result = await CreateHandler().Handle(Command((10, 101), (10, 100)), TestContext.Current.CancellationToken);

        Assert.Equal(1, result.Updated);
        Assert.Equal(100, _recommendations[0].CategoryId);
    }

    [Fact]
    public async Task Handle_TooManyAssignments_Throws()
    {
        var pairs = Enumerable.Range(0, SetRecommendationCategoriesHandler.MaxAssignments + 1)
            .Select(i => (i, (int?)100)).ToArray();

        await Assert.ThrowsAsync<ArgumentException>(() =>
            CreateHandler().Handle(Command(pairs), TestContext.Current.CancellationToken));
    }
}
