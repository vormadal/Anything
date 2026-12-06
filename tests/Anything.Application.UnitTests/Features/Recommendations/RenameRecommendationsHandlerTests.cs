using Anything.Application.Features.Recommendations.Commands;
using Anything.Application.Realtime;
using Anything.Application.UnitTests.Helpers;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using NSubstitute;
using Xunit;

namespace Anything.Application.UnitTests.Features.Recommendations;

public class RenameRecommendationsHandlerTests
{
    private const int HouseholdId = 1;
    private const int OtherHouseholdId = 2;
    private const int ListA = 50;
    private const int ListB = 51;
    private const int TodoList = 52;
    private const int ForeignList = 60;

    private readonly IRepository<ShoppingListRecommendation> _repo = Substitute.For<IRepository<ShoppingListRecommendation>>();
    private readonly IRepository<ShoppingList> _listRepo = Substitute.For<IRepository<ShoppingList>>();
    private readonly IRepository<ShoppingListItem> _itemRepo = Substitute.For<IRepository<ShoppingListItem>>();
    private readonly IUnitOfWork _unitOfWork = Substitute.For<IUnitOfWork>();
    private readonly TimeProvider _timeProvider = Substitute.For<TimeProvider>();
    private readonly IHouseholdContext _householdContext = Substitute.For<IHouseholdContext>();
    private readonly IRealtimeNotifier _notifier = Substitute.For<IRealtimeNotifier>();
    private readonly List<ShoppingListRecommendation> _recommendations;
    private readonly List<ShoppingListItem> _items;

    public RenameRecommendationsHandlerTests()
    {
        _householdContext.HouseholdId.Returns(HouseholdId);
        _timeProvider.GetUtcNow().Returns(new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero));

        _recommendations =
        [
            new() { Id = 10, HouseholdId = HouseholdId, ShoppingListId = ListA, Name = "Milk (the lactose free one!)" },
            new() { Id = 11, HouseholdId = HouseholdId, ShoppingListId = ListA, Name = "Bread" },
            new() { Id = 12, HouseholdId = HouseholdId, ShoppingListId = ListA, Name = "Eggs x12" },
            // List B has its own suggestion of the same name; it owns list B's items.
            new() { Id = 13, HouseholdId = HouseholdId, ShoppingListId = ListB, Name = "Eggs x12" },
            new() { Id = 14, HouseholdId = HouseholdId, ShoppingListId = ListA, Name = "butter" },
            new() { Id = 20, HouseholdId = OtherHouseholdId, ShoppingListId = ForeignList, Name = "Apples" },
        ];
        _repo.Query().Returns(_ => _recommendations.AsAsyncQueryable());

        _listRepo.Query().Returns(_ => new List<ShoppingList>
        {
            new() { Id = ListA, HouseholdId = HouseholdId, Name = "A" },
            new() { Id = ListB, HouseholdId = HouseholdId, Name = "B" },
            new() { Id = TodoList, HouseholdId = HouseholdId, Name = "Todo", Type = ListType.General },
            new() { Id = ForeignList, HouseholdId = OtherHouseholdId, Name = "Theirs" },
        }.AsAsyncQueryable());

        _items =
        [
            new() { Id = 1, ShoppingListId = ListA, Name = "milk (the lactose free one!)" },
            new() { Id = 2, ShoppingListId = ListA, Name = "Milk (the lactose free one!)", CompletedOn = DateTime.UtcNow },
            new() { Id = 3, ShoppingListId = ListB, Name = "Milk (the lactose free one!)" },
            new() { Id = 4, ShoppingListId = TodoList, Name = "Milk (the lactose free one!)" },
            new() { Id = 5, ShoppingListId = ForeignList, Name = "Milk (the lactose free one!)" },
            new() { Id = 6, ShoppingListId = ListA, Name = "Eggs x12" },
            new() { Id = 7, ShoppingListId = ListB, Name = "Eggs x12" },
        ];
        _itemRepo.Query().Returns(_ => _items.AsAsyncQueryable());
    }

    private RenameRecommendationsHandler CreateHandler() =>
        new(_repo, _listRepo, _itemRepo, _householdContext, _unitOfWork, _timeProvider, _notifier);

    private static RenameRecommendationsCommand Command(params (int Id, string Name)[] pairs) =>
        new(pairs.Select(p => new RecommendationRename(p.Id, p.Name)).ToList());

    private Task<RenameRecommendationsResult> Run(params (int Id, string Name)[] pairs) =>
        CreateHandler().Handle(Command(pairs), TestContext.Current.CancellationToken);

    [Fact]
    public async Task Handle_RenamesSuggestion_AndItsItemsOnItsOwnList()
    {
        var result = await Run((10, " Lactose-free milk "));

        Assert.Equal(1, result.Renamed);
        Assert.Equal(2, result.ListItemsRenamed);
        Assert.Equal("Lactose-free milk", _recommendations[0].Name);
        Assert.NotNull(_recommendations[0].ModifiedOn);
        // Open and completed items on its list, regardless of case.
        Assert.All(_items.Where(i => i.Id is 1 or 2), i => Assert.Equal("Lactose-free milk", i.Name));
        // Another list, not a shopping list, or not this household.
        Assert.Equal("Milk (the lactose free one!)", _items[2].Name);
        Assert.Equal("Milk (the lactose free one!)", _items[3].Name);
        Assert.Equal("Milk (the lactose free one!)", _items[4].Name);
        await _unitOfWork.Received(1).SaveChanges(Arg.Any<CancellationToken>());
        await _notifier.Received(1).Notify(SyncEvent.ShoppingListItems(ListA), HouseholdId, Arg.Any<CancellationToken>());
        await _notifier.DidNotReceive().Notify(SyncEvent.ShoppingListItems(ListB), HouseholdId, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_Rename_OnlyTouchesItsOwnList()
    {
        var result = await Run((12, "Eggs"));

        Assert.Equal(1, result.ListItemsRenamed);
        Assert.Equal("Eggs", _items[5].Name);
        Assert.Equal("Eggs x12", _items[6].Name);
    }

    [Fact]
    public async Task Handle_OtherListsRename_OnlyTouchesThatList()
    {
        var result = await Run((13, "Eggs"));

        Assert.Equal(1, result.ListItemsRenamed);
        Assert.Equal("Eggs x12", _items[5].Name);
        Assert.Equal("Eggs", _items[6].Name);
    }

    [Fact]
    public async Task Handle_NameHeldByAnotherSuggestionOnTheList_IsAConflict()
    {
        var result = await Run((10, "BREAD"));

        Assert.Equal(0, result.Renamed);
        var conflict = Assert.Single(result.Conflicts);
        Assert.Equal(new RecommendationRenameConflict(10, "BREAD", 11), conflict);
        Assert.Equal("Milk (the lactose free one!)", _recommendations[0].Name);
        await _unitOfWork.DidNotReceive().SaveChanges(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_SameNameOnADifferentList_IsNotAConflict()
    {
        // 13 is list B's; "Bread" exists only on list A.
        var result = await Run((13, "Bread"));

        Assert.Equal(1, result.Renamed);
        Assert.Empty(result.Conflicts);
    }

    [Fact]
    public async Task Handle_TwoRenamesToOneName_SecondConflictsWithFirst()
    {
        var result = await Run((10, "Milk"), (12, "milk"));

        Assert.Equal(1, result.Renamed);
        Assert.Equal(new RecommendationRenameConflict(12, "milk", 10), Assert.Single(result.Conflicts));
    }

    [Fact]
    public async Task Handle_CaseOnlyChange_RenamesSuggestionButNotItems()
    {
        var result = await Run((14, "Butter"));

        Assert.Equal(1, result.Renamed);
        Assert.Equal(0, result.ListItemsRenamed);
        Assert.Equal("Butter", _recommendations[4].Name);
    }

    [Fact]
    public async Task Handle_ReportsUnknownInvalidAndUnchanged()
    {
        var result = await Run((11, "Bread"), (20, "Pears"), (999, "X"), (14, "  "), (12, new string('a', 201)));

        Assert.Equal(0, result.Renamed);
        Assert.Equal(1, result.Unchanged);
        Assert.Equal(new[] { 20, 999 }, result.UnknownRecommendationIds);
        Assert.Equal(new[] { 12, 14 }, result.InvalidNameIds);
        Assert.Equal("Apples", _recommendations[5].Name);
        await _unitOfWork.DidNotReceive().SaveChanges(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_TooManyRenames_Throws()
    {
        var pairs = Enumerable.Range(0, RenameRecommendationsHandler.MaxRenames + 1).Select(i => (i, "x")).ToArray();

        await Assert.ThrowsAsync<ArgumentException>(() => Run(pairs));
    }
}
