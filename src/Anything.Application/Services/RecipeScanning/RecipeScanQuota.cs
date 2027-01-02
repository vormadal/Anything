using Anything.Application.Configuration;
using Microsoft.Extensions.Options;

namespace Anything.Application.Services.RecipeScanning;

/// <summary>
/// Caps scans per household per UTC day. In memory on purpose: it guards
/// against a runaway bill, so resetting on a restart is acceptable.
/// </summary>
public class RecipeScanQuota(IOptions<RecipeScanSettings> settings, TimeProvider timeProvider)
{
    private readonly Lock _lock = new();
    private readonly Dictionary<int, int> _usedToday = [];
    private DateOnly _day;

    /// <summary>Counts one scan, or returns false when the household has none left today.</summary>
    public bool TryUse(int householdId)
    {
        var today = DateOnly.FromDateTime(timeProvider.GetUtcNow().UtcDateTime);
        lock (_lock)
        {
            if (today != _day)
            {
                _day = today;
                _usedToday.Clear();
            }

            var used = _usedToday.GetValueOrDefault(householdId);
            if (used >= settings.Value.DailyLimitPerHousehold)
                return false;

            _usedToday[householdId] = used + 1;
            return true;
        }
    }
}
