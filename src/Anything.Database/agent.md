# Anything.Database

Infrastructure layer. EF Core implementation of the repository/UoW pattern; owns the DB schema.

## Structure

- `ApplicationDbContext.cs` — single `DbContext`; all `DbSet<T>` registrations here
- `Configurations/` — one `IEntityTypeConfiguration<T>` class per entity (table names, columns, indexes, FK constraints)
- `Migrations/` — EF Core auto-generated migration files; never edit manually
- `Repositories/Repository.cs` — generic `IRepository<T>` implementation backed by `DbContext`
- `Repositories/UnitOfWork.cs` — wraps `SaveChangesAsync()`
- `DependencyInjection.cs` — `AddDatabase()` extension; registers DbContext and repositories

## Key Patterns

- Keep all EF-specific config (column types, indexes, cascade rules) in the `Configurations/` classes, not in entity attributes.
- Add migrations with: `dotnet ef migrations add <Name> --project src/Anything.Database --startup-project src/Anything.API`
- Apply with: `dotnet ef database update --project src/Anything.Database --startup-project src/Anything.API`
- Global query filters for soft deletes (`DeletedOn == null`) should be set in entity configurations, not per-query.
- The `Repository<T>` exposes `Query()` as raw `IQueryable<T>` — callers are responsible for filtering and projection.
- **Don't hand-add an index for a bare FK column (e.g. `HouseholdId`) — EF already creates one by convention** for every `HasForeignKey(...)` configuration (confirmed against the generated migrations: every entity's `HouseholdId` FK already has its own `IX_<Table>_HouseholdId`). Only add an explicit `HasIndex` for a *compound* key a query actually filters/sorts by (e.g. `(HouseholdId, Name)` uniqueness), and only with real `EXPLAIN ANALYZE` evidence of a seq scan — indexes aren't free, they cost every insert/update/soft-delete on that table.

## Migrations are auto-generated — do not hand-write them

- The `update-ef-migrations` workflow detects pending model changes (new/changed entities or `IEntityTypeConfiguration`s under `src/Anything.Core/**` or `src/Anything.Database/**`) on non-main pushes, runs `dotnet ef migrations add`, and commits the migration back. **Do not hand-write migrations** (especially in web sessions where `dotnet ef` is unavailable) — push the entity/configuration change and let the workflow generate it. Design-time generation needs only a connection string, not a live DB.
- **Integration tests need the migration too.** The test host runs the API's startup `MigrateAsync`, which escalates `PendingModelChangesWarning` to an error — so on a push that changes the model, *every* integration test fails in ~1 ms ("Collection fixture … threw in InitializeAsync") until `update-ef-migrations` commits the migration. Its commit is `[skip ci]`, so push one more real change afterwards to get a green run. And if a model-changing push fails to *compile*, the bot generates nothing; the fix commit must itself touch `src/Anything.Core/**` or `src/Anything.Database/**` or the bot never re-runs.

## pg_trgm fuzzy search

`EF.Functions.TrigramsSimilarity`/`TrigramsWordSimilarity` are **not** available in `Npgsql.EntityFrameworkCore.PostgreSQL` 10 (the Trigrams plugin stopped at EF Core 5); referencing them fails the build with `CS1061`. Instead:

- Declare a static stub (`src/Anything.Core/Search/PgTrigramFunctions.cs`) and map it in `ApplicationDbContext.OnModelCreating` with `modelBuilder.HasDbFunction(...).HasName("word_similarity")`.
- Enable the extension with `modelBuilder.HasPostgresExtension("pg_trgm")` and add GIN trigram indexes via `builder.HasIndex(e => e.Name).HasMethod("gin").HasOperators("gin_trgm_ops")` in the entity configs (model-level, so `update-ef-migrations` generates the `CREATE EXTENSION`/GIN-index migration).
- `word_similarity`/`similarity` return SQL `real`, so the C# stub must return `float` (not `double`) or Npgsql throws a read cast error.
- Use `word_similarity(query, name)` (not `similarity`) — it scores the query against the closest word-extent of the name, so a typo like `"chickn"` still matches `"Chicken Curry"` (plain `similarity` is penalised by length difference). The shared threshold lives in `Anything.Application.Common.FuzzySearch`.

## Cross-entity search index (SearchDocument)

`SearchDocument` (one row per indexed source entity — `Recipe`, `ShoppingList`, `InventoryItem`) backs a single `/api/search` endpoint spanning entity types, combining Postgres full-text search with the existing pg_trgm fuzzy fallback:

- **Generated `tsvector` column, not a mapped CLR property.** `SearchDocumentConfiguration` declares it as a shadow property (`builder.Property<NpgsqlTsVector>("SearchVector").HasComputedColumnSql("to_tsvector('simple', \"Title\" || ' ' || \"Content\")", stored: true)`) with a GIN index. There is no `HasGeneratedTsVectorColumn` helper in `Npgsql.EntityFrameworkCore.PostgreSQL` 10.0.1 — this raw computed-column SQL *is* the idiomatic way, not a fallback. Query it with `EF.Property<NpgsqlTsVector>(d, "SearchVector")` — never add a `NpgsqlTsVector` CLR property to `SearchDocument` itself, since `Anything.Core` must stay dependency-free.
- **`EF.Functions.ToTsVector`/`PlainToTsQuery`/`ToTsQuery` and `.Matches(...)` are natively supported** by the Npgsql EF provider (unlike `word_similarity`/`similarity` — no `HasDbFunction` stub needed for these). **But they must be called inline, inside the query expression** — `var tsQuery = EF.Functions.PlainToTsQuery("simple", term);` followed by referencing `tsQuery` inside `.Where()`/`.Select()` executes the call as an ordinary, untranslated C# statement (it runs *before* the query is built, not as part of it) and throws at runtime — a 500 that unit tests mocking `IRepository<T>` can't catch and `dotnet build` can't catch either, only a real query execution. Same rule as `PgTrigramFunctions.WordSimilarity`/`Similarity`: these `EF.Functions`-style calls are stubs with no in-memory implementation, meaningful only when EF's LINQ provider sees the method call *inside* the expression tree it's translating. Write `EF.Property<NpgsqlTsVector>(d, "SearchVector").Matches(EF.Functions.PlainToTsQuery("simple", term))` directly in the `.Select()`/`.Where()` lambda instead.
- **Why the query lives in `Anything.Database.Services.SearchIndexService`, not an Application handler using `IRepository<SearchDocument>` directly:** `EF.Property<NpgsqlTsVector>` and the Npgsql full-text extension methods require referencing `NpgsqlTypes`/the Npgsql EF provider. `Anything.Application` never references `Npgsql.EntityFrameworkCore.PostgreSQL` (only `PgTrigramFunctions`' plain `float(string,string)` stub, which has zero Npgsql types in its signature) — adding a direct reference there would be a real infrastructure leak even though no `Anything.ArchitectureTests` check currently catches package-level (as opposed to project-level) dependencies. Instead, `ISearchIndexService` is defined in `Anything.Core.Services` and implemented in `Anything.Database` — same split as `IRepository<T>`/`IUnitOfWork`, not the `IPasswordService`-style split (interface in Core, impl in `Application.Services`) used by the other Core service interfaces.
- **Index maintenance is centralized in `SearchIndexInterceptor`** (`SaveChangesInterceptor`), not scattered across command handlers. Entities opt in via `ISearchable` (`src/Anything.Core/agent.md`). The tricky part: an `Added` entity's id isn't known until after insert, so those are staged during `SavingChangesAsync` (keyed by `DbContext` instance via a `ConditionalWeakTable`, not by interceptor instance, in case the interceptor instance is ever shared across scopes) and flushed with a second, independent `SaveChangesAsync` call in `SavedChangesAsync` once the id is populated — safe because it runs after the original save already committed, so it isn't reentrant into the same save operation.
- **Backfill is an explicit command, not automatic on startup** — either the global-admin variant (`RebuildSearchIndexCommand`, `POST /api/search/rebuild-index`, all households) or the household-manager self-serve variant (`RebuildHouseholdSearchIndexCommand`, `POST /api/search/rebuild-index/household`, caller's household only). Needed after this feature deploys (existing rows predate the interceptor and are never indexed retroactively) or after changing what gets indexed.
- **Real-Postgres integration tests are the only real verification for this feature.** `EF.Property<NpgsqlTsVector>(...).Matches(...)` and the pg_trgm fallback can't be checked by a unit test (which mocks `IRepository<T>`, never touching a real query translation) or by `dotnet build` — a translation mistake only throws when the query executes against Postgres. `tests/Anything.API.IntegrationTests/SearchEndpointTests.cs` exercises substring matching, typo tolerance, soft-delete exclusion, and household scoping against the real Testcontainers Postgres instance.
- **`InventoryItem`'s custom fields (`InventoryItemField`) and attachments (`InventoryAttachment`) are deliberately not `ISearchable`.** They live in their own tables, separate from the `InventoryItem` row the interceptor watches, so a custom field's label/value (e.g. "Serial number: ABC123") is invisible to `/api/search` even though `InventoryItem.SearchContent` itself does include the item's own `Brand`/`Model`/`SerialNumber`/`Notes` columns (truncated via `SearchDocumentLimits.Truncate` — same overflow risk as `Note.SearchContent`, since brand+model+serial+notes combined has no single bound). If custom fields ever need to be searchable, they can't just implement `ISearchable` themselves (a `SearchDocument` per field would be the wrong granularity) — the fix would be projecting the item's own fields into `InventoryItem.SearchContent`, which requires a query at write time the interceptor doesn't currently do (today `SearchContent` only reads properties already loaded on the entity in memory).

## PushDevice endpoint uniqueness

`PushDevice.Endpoint` carries a **globally** unique index — not unique per user.
That is what makes registration an upsert: browsers hand back the same endpoint
on most page loads, so an insert-only path would trip the index constantly. It
also forces the right behaviour when a browser changes hands — the row moves to
the new user rather than leaving the previous account subscribed to someone
else's device. `RegisterPushDeviceHandler` therefore matches on endpoint alone,
ignoring both `UserId` and `DeletedOn` (re-subscribing revives a pruned row).

## Notification dedupe index

`Notification` carries a unique index on `(UserId, Category, SourceKey)` that
does the deduplication work for `INotificationDispatcher`. Two properties of it
are load-bearing:

- **Null `SourceKey` never collides.** Postgres treats NULLs as distinct in a
  unique index, so one-off sends (announcements) can repeat freely while keyed
  ones (a scheduled sweep's `bill:12:2026-09`) cannot.
- **It spans soft-deleted rows.** There is no `DeletedOn IS NULL` filter, so the
  dispatcher's pre-check must not filter on `DeletedOn` either — doing so would
  turn a redelivery to someone who dismissed the notification into a constraint
  violation on an otherwise-fine save.

The inbox itself reads through `(HouseholdId, UserId, CreatedOn)`, which covers
both the newest-first list and the unread count (they differ only by a `ReadOn`
predicate).

## ShoppingListRecommendation uniqueness (index mechanics)

Suggestions belong to one list (`ShoppingListId` non-nullable since the shared scope was removed; see `src/Anything.Application/agent.md`), so uniqueness is one plain unique index on `(HouseholdId, ShoppingListId, Name)`. Its predecessor was two partial indexes because a nullable column needed `NULLS NOT DISTINCT` semantics — **don't** reach for `.AreNullsDistinct(false)` if a nullable scope ever comes back: it requires PG15+ and once crashed the deploy on `MigrateAsync()` (CapRover's build-only check passes, every request fails).
- **Making the column non-nullable needs a hand edit to the generated migration.** `update-ef-migrations` emits a bare `AlterColumn(nullable: false)`, which fails on existing `NULL` rows and takes the API down at startup. Add `migrationBuilder.Sql("DELETE FROM \"ShoppingListRecommendations\" WHERE \"ShoppingListId\" IS NULL;")` at the top of `Up`, before the index drops and the `AlterColumn`. The same applies to any future nullable→required change: the bot can't know what to do with existing data.
