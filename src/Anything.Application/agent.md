# Anything.Application

Business logic layer. Contains all CQRS handlers, domain services, and configuration.

## Structure

- `Features/<Domain>/Commands/` — write-side handlers (`Create*`, `Update*`, `Delete*`)
- `Features/<Domain>/Queries/` — read-side handlers (`Get*`, `List*`)
- `Services/` — cross-cutting services:
  - `TokenService` / `ITokenService` — JWT generation and refresh
  - `PasswordService` / `IPasswordService` — BCrypt hashing
  - `RecipeImageService` / `IRecipeImageService` — image upload orchestration
  - `MinioStorageService` — S3-compatible object storage
  - `RecipeParserService` / `IRecipeParserService` — scrape/parse recipes from URLs
    - Parsing lives in `Services/RecipeParsing/`: `RecipeJsonLdParser` first, `RecipeMicrodataParser` as fallback. JSON-LD must stay tolerant — real sites nest the Recipe at any depth (`@graph`, `mainEntity`), prefix its type (`schema:Recipe`), and ship JSON with raw newlines/trailing commas. A strict parse silently returns 422 "no recipe found" (issue #809). Add a unit test with the offending markup for any new site that fails.
  - `HouseholdContext` — scoped carrier for the current household ID
  - `ShoppingListHelpers`, `BillHelpers` — shared domain logic helpers
- `Configuration/` — `AdminSettings`, `JwtSettings`, `ImageSettings` (bound from appsettings)
- `Realtime/` — interfaces for SSE notification contracts
- `Notifications/` — `INotificationDispatcher` + `NotificationDispatcher`, the single writer of `Notification` rows
- `DependencyInjection.cs` — `AddApplication()` extension; uses Scrutor for handler scanning

## Key Patterns

- Each handler is one file: `{Verb}{Noun}Handler.cs` implements `IRequestHandler<TRequest, TResponse>`.
- Handlers returning domain entities let the endpoint decide the HTTP status code (`Results.Created`); handlers that own HTTP semantics return `IResult` directly.
- All data access goes through `IRepository<T>` and `IUnitOfWork` — never `DbContext` directly.
- Soft deletes: queries always filter `WHERE DeletedOn == null`.
- Timestamps: set `CreatedOn`/`ModifiedOn`/`DeletedOn` to `DateTime.UtcNow` in the handler, not in the DB.
- Fuzzy search uses a shared threshold in `Anything.Application.Common.FuzzySearch`; the pg_trgm plumbing (`word_similarity`, GIN indexes) lives in `src/Anything.Database/agent.md`.
- Cross-entity search (`Features/Search/`) is the one place Application queries through a Core service interface (`ISearchIndexService`) instead of `IRepository<T>` directly — its implementation needs Postgres full-text search types that Application must not reference. See `src/Anything.Database/agent.md` → "Cross-entity search index" for why, and `src/Anything.Core/agent.md` for `ISearchable`. Its two rebuild commands (`RebuildSearchIndexCommand` — global admin, all households; `RebuildHouseholdSearchIndexCommand` — household manager, caller's household only) share one `internal static` helper (`SearchIndexRebuilder.Rebuild`, same file) taking an optional `householdId` filter, rather than duplicating the upsert/orphan-removal logic per command — the two-distinct-commands-plus-shared-helper shape is the pattern to follow for any future "global admin variant + household-self-serve variant" pair, rather than one command with a nullable parameter and mixed authorization.

## Notification dispatch

`INotificationDispatcher.Dispatch` is the only thing that creates notifications.
A caller describes *what happened* (`NotificationDispatch`); the dispatcher
resolves recipients, drops opt-outs, skips duplicates, saves and pushes the SSE
event. Three rules that are easy to get wrong:

- **It commits.** It calls `IUnitOfWork.SaveChanges` itself, so call it *after*
  the calling handler has saved its own work (see `AddHouseholdMemberHandler`) —
  otherwise a notification failure can roll back the thing being notified about.
- **`LinkUrl` is a server-side literal**, built by the calling handler
  (`$"/households/{id}"`). Never forward one from a request body: it's rendered
  as a link, so a caller-supplied value is an open-redirect/`javascript:` surface.
  No contract in `Anything.Contracts.Notifications` accepts one.
- **`SourceKey` buys idempotency, and costs redelivery.** Set it for anything a
  sweep or retry could produce twice (`bill:12:2026-09`); leave it null for
  one-off user actions. The dedupe check deliberately ignores `DeletedOn`,
  because the unique index spans soft-deleted rows — treating a dismissed
  notification as absent would turn a redelivery into a constraint violation.
  That also means a keyed notification is never re-sent after dismissal, which
  is why `AddHouseholdMember` uses no key: a member removed and added back
  should be announced again.

Recipients are always intersected with the household's members, including when
`RecipientUserIds` is given — a caller can't address someone outside the
household.

## Recipe photo scanning

`Services/RecipeScanning/` reads a recipe from up to four photos with a vision
model. `ScanRecipePhotosHandler` owns validation, the daily household quota and
the HTTP statuses, and saves nothing: the user reviews the result first.

- **`IRecipeScanner` is the provider seam.** `ClaudeRecipeScanner` is the only
  class that knows about Claude. To use something else, such as a self-hosted
  model, write one class: send `RecipeScanFormat.Instructions`, `SchemaJson` and
  the photos, pass the answer to `RecipeScanFormat.Parse`, and throw
  `RecipeScanException` on failure. Then change its registration in
  `DependencyInjection.cs`. Keep provider names out of the contracts, the
  endpoints and the frontend.
- **Opt-in like Web Push.** It needs `RecipeScan__Claude__ApiKey` and
  `RecipeScan__Claude__Model` in the environment. Without both, `scan/config`
  says `enabled: false` and the frontend hides the option.
  `RecipeScan__DailyLimitPerHousehold` defaults to 30.
- **Don't give a scanner an `IHttpClientFactory` client.** ServiceDefaults adds
  the standard resilience handler to all of them, and its 10-second attempt
  timeout is shorter than a normal scan. nginx's 60-second limit is the upper
  bound, so a scanner must give up before that.

## Web Push

`NotificationDispatcher` enqueues a `PushDispatch` after it has saved and
notified — queued, never awaited against a push service, so adding a household
member doesn't pay third-party HTTP latency. The chain is
`IPushDispatchQueue` (in-memory bounded channel) → `PushSenderHostedService`
(in the API, since that's the host) → `IPushSender`, resolved in a fresh scope
per item so no repository is held for the process lifetime.

- **Push narrows in-app, it never bypasses it.** `EnqueuePush` runs on the
  recipients that already survived the `InAppEnabled` filter, so a user with
  in-app off gets no push even with push on — there is no notification to push.
- **The dispatcher asks `VapidCredentials.IsConfigured` before doing any push
  work.** Without keys — the default, and the state of every deployment that
  hasn't opted in — the push opt-out lookup would otherwise run on every single
  dispatch just to feed a queue whose sender returns immediately.
- **`VapidCredentials` is the single "is push on?" answer.** It is a singleton
  (`VapidAuthentication` caches its signed token and is disposable) and reports
  itself unconfigured when any of the three settings is missing. The DI graph is
  identical either way: services are registered unconditionally and short-circuit
  on that flag, rather than the container shape depending on configuration.
- **Never widen `WebPushSender.IsGone`.** See CLAUDE.md — only 404/410 are
  permanent, and anything else deleting a device silently unsubscribes real
  browsers.

## Security & Performance Rules

- **Scope inside the query, never fetch-then-check.** Every handler touching household data filters `HouseholdId == householdContext.HouseholdId && DeletedOn == null` in the EF query itself (any Inventory handler is the model). An id from the route is untrusted until that filter has run — this is the app's *only* tenant-isolation mechanism.
- **Uploads validate size AND content type before storage.** `UploadValidation.ValidateFileSize` plus `ValidateImageContentType` (recipe/note images) or `ValidateAttachmentContentType` (bill/inventory attachments) — never store a client-supplied `ContentType` unchecked. Widening an allowlist also means updating `anything-frontend/src/lib/uploadAccept.ts`, which mirrors it.
- **Bearer-style secrets are credentials.** Refresh/share/invite tokens: generate with `RandomNumberGenerator` (`TokenService.GenerateRefreshToken`, or `SecureTokenGenerator.GenerateHexToken` in `Common/` for invite/share links — never `Guid.NewGuid()`), never log them, and store only a hash where the value is ever looked back up (`RefreshToken.Token` is `ITokenService.HashRefreshToken`'s output, not the raw token — see `Login`/`RefreshToken` handlers).
- **Any server-side fetch of a user-supplied URL is an SSRF surface.** A new one must allow only http/https, reject private/loopback/link-local hosts, cap response size, and validate each redirect hop — `RecipeParserService.FetchHtml` + `OutboundUrlGuard`/`IOutboundAddressResolver` (in `Common/`) are the model; its `HttpClient` registration disables auto-redirect on purpose. Inject the resolver so unit tests don't do live DNS.
- **Read handlers add `.AsNoTracking()` to every `.Query()` call.** `repository.Query()` returns a *tracking* queryable by default; every handler under a `Queries/` folder is read-only by convention in this codebase (none save), so `.Query().AsNoTracking()` is the standard opening of any query chain there — see any handler in `Features/*/Queries/` for the pattern. It's a no-op against the unit tests' in-memory `IQueryable` mock (EF Core's `AsNoTracking` short-circuits to a no-op for any non-EF `IQueryProvider`), so it never needs test changes. Reserve tracked entity materialization for `Commands/` handlers that mutate and save.
- **Stream large payloads; don't buffer.** `MinioStorageService.GetFileStream` bridges MinIO's callback-based `GetObjectAsync` through a bounded `System.IO.Pipelines.Pipe` (64 KB backpressure threshold) rather than copying the whole object into a `MemoryStream` first — that's the pattern to follow for any new file-serving path, not the `MemoryStream` shortcut.

## ShoppingListRecommendation scoping (query & seeding)

Every suggestion belongs to exactly one shopping list (`ShoppingListId` is non-nullable). There used to be a *shared* scope (`null`, shown on every list) left over from the single global list; it was removed in 2026-12 — the migration deletes the remaining shared rows rather than moving them, since nearly every one duplicated a list's own. (Index mechanics: `src/Anything.Database/agent.md`.)

- **Query rule** for a list's typeahead/management view: `HouseholdId == h && ShoppingListId == listId`. Without a list id (recipe ingredient autocomplete) search the whole household; duplicates across lists are deduped by lower-cased name, lowest id winning (`ItemSuggestionRanker`, `GetShoppingListItems`).
- **Seeding sites** (`AddShoppingListItem`, `ShoppingListHelpers`, `AddRecipeToShoppingList`, `AddFoodPlanToShoppingList`) set `ShoppingListId` to the destination list and check "already exists" on that list only.
- **Recipes no longer seed suggestions.** `AddRecipeIngredient`/`ImportRecipe`/`ReimportRecipe` used to seed shared rows; with no shared scope there is no list to put them on. An ingredient becomes a suggestion when it is added to a list (hidden, `includeInSuggestions: false`, as before).
- Categories are managed only over MCP (`ShoppingCategoryTools`): the `/api/suggestion-categories` endpoints and the UI's categories / import-export / merge-duplicates screens were removed. The handlers stay. `DeleteSuggestionCategory` clears `CategoryId` on that category's suggestions so they count as uncategorized again.
- Recipe tags have no catalog table — a tag is a name on a per-recipe `RecipeTag` row, matched case-insensitively everywhere. Bulk tagging is MCP-only via `ChangeRecipeTagsCommand` (by recipe id, add or remove individual tags, a recipe's other tags untouched, bad entries reported not fatal; an added tag that matches an existing one takes the given spelling) and `GetRecipeOverviewQuery` for reads. It replaced the name-keyed export/import, which failed a whole file on one unknown or duplicated recipe name. `RenameRecipeTag` special-cases a case-only rename: otherwise every recipe "collides" with its own tag and the tag is deleted instead of renamed.
- **No create endpoint.** `POST /api/shopping-list-recommendations` was removed: the seeding sites above are the only way a suggestion comes into existence. Integration tests create one by adding a list item.
- Admin endpoints: `DELETE /api/shopping-list-recommendations/by-list/{id}` clears a list's suggestions; `POST .../transfer` (`{ fromShoppingListId, toShoppingListId }`, both required) moves them and **drops** any source whose name already exists in the destination (case-insensitive, so it never trips the unique index), returning `{ moved, dropped }`; `GET /all` accepts `shoppingListId`/`includeInSuggestions` (the handler also takes `categoryId`/`uncategorized` for MCP).
