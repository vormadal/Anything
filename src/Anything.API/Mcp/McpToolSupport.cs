using Anything.Core.Constants;
using Anything.Core.Entities;
using Anything.Core.Repositories;
using Anything.Core.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using ModelContextProtocol;

namespace Anything.API.Mcp;

/// <summary>Plumbing shared by the MCP tool classes.</summary>
internal static class McpToolSupport
{
    /// <summary>
    /// The first line of every tool result, so which household is being changed
    /// is visible in each tool call Claude shows, not only at the start.
    /// </summary>
    internal static async Task<string> Header(
        IRepository<Household> householdRepository, IHouseholdContext householdContext, CancellationToken ct)
    {
        var name = await householdRepository.Query().AsNoTracking()
            .Where(h => h.Id == householdContext.HouseholdId)
            .Select(h => h.Name)
            .FirstOrDefaultAsync(ct);
        return $"Household: {name ?? "unknown"} (id {householdContext.HouseholdId})\n";
    }

    /// <summary>Turns a handler's error <see cref="IResult"/> into a tool error the agent can read.</summary>
    internal static void ThrowIfFailed(IResult result, string fallbackMessage)
    {
        if (result is IStatusCodeHttpResult { StatusCode: >= 400 })
            throw new McpException(result is IValueHttpResult { Value: string error } ? error : fallbackMessage);
    }

    internal static bool CanWrite(IHouseholdContext householdContext) =>
        HouseholdRoles.IsManager(householdContext.Role);

    /// <summary>
    /// Endpoint filters such as <c>RequireHouseholdManager()</c> don't run for tool
    /// calls, so every writing tool checks the role itself.
    /// </summary>
    internal static void EnsureCanWrite(IHouseholdContext householdContext, string what)
    {
        if (!CanWrite(householdContext))
            throw new McpException($"Only household owners and admins can change {what}.");
    }

    /// <summary>Clamps paging arguments the agent sent.</summary>
    internal static (int Skip, int Take) Page(int limit, int offset, int maxPageSize) =>
        (Math.Max(offset, 0), Math.Clamp(limit, 1, maxPageSize));
}
