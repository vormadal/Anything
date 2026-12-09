# anything-frontend/src/components

Reusable UI components shared across multiple pages.

## Structure

- Root level — feature-specific shared components:
  - Dialogs: `AddToFoodPlanDialog`, `CompleteListDialog`, `CreateLocationDialog`, `CreateVendorDialog`, `EditListNameDialog`
  - `suggestions/` — `SuggestionsTab`, the household Suggestions admin page's body (per-list suggestions: visibility, rename, move, clear). There are deliberately no create form (adding an item to a list creates the suggestion), category, import/export or merge-duplicates screens — that is done by an agent over MCP; don't add them back without asking.
  - `inventory/` — pieces shared by the four Storage routes: `PlaceFormDialog`, `BoxFormDialog`, `ItemFormDialog` (create and edit in one component, keyed off whether an entity is passed; item metadata sits behind an "Add more details" toggle, collapsed by default), `ConfirmDeleteDialog`, `DetailActionsMenu`, `InventorySelect`, `InventoryRow`/`InventoryList`, `WarrantyBadge` (renders `describeWarranty` from `@/lib/inventory`), `CustomFieldsEditor` (item-only; wholesale replace via `useUpdateInventoryItemFields`), the photo/document components below, and `inventoryFormStyles.ts` for the repeated Tailwind field classes
  - Layout/nav: `AppLayout`, `PageTitle`, `FloatingActions` (the page's floating action button — see "Page actions" below), `HeaderMenu` (the header's ⋮ menu)
  - Feature UI: `CookingModeDrawer`, `ListItemsStatus`, `RecipeImageUpload`, `BillRecurrenceFields` (Recurring/One-time toggle, an optional Amount+Date row right under it — create form only, since edit has no initial-amount concept to bind — then, only while Recurring, Frequency+Payment; shared by `bills/new` and `bills/[id]/edit` so the two forms can't drift out of sync with the backend's recurrence invariant), `BillEntryForm` (the "quick add" amount+date+notes form used by the price-history section on `bills/[id]`), `BillPriceHistorySection` (that price-history list itself — see "Bills detail page" below)
  - Auth: `AuthGuard`
  - Error: `ErrorBoundary`, `LoadErrorState` (the "this section failed to load, it isn't empty" block — see below)
  - PWA: `ServiceWorkerRegistration`, `OfflineBanner` (shown app-wide via `useOnlineStatus()`; the underlying offline read/write support is scoped to shopping list / general checklist items only — see `src/lib/agent.md`)
- `ui/` — Shadcn UI primitives (`button`, `dialog`, `dropdown-menu`, `sheet`, `combobox-field`, `count-badge`, `sonner`, etc.)
  - Add new Shadcn components manually by copying from the Shadcn docs into this folder

## Key Patterns

- Components that use hooks or browser APIs must have `"use client"` at the top.
- Shadcn components in `ui/` are owned by this project — modify them freely (they are not a dependency).
- Dialogs manage their own open/close state via a companion hook in `src/hooks/` (e.g., `useEditListNameDialog`).
- **Don't let a dropdown auto-open over content it doesn't own.** A `position: absolute` suggestions list is fine while the user is actively typing (it overlays the space below the input without shifting layout), but breaks when the dropdown can auto-open on mount and stay open indefinitely (e.g. the food-plan day dialog's `showSuggestionsOnOpen` for empty upcoming days, where the input never blurs) — the floating box then covers unrelated controls further down and permanently intercepts their clicks. Render such an auto-openable list in normal document flow (no `absolute`/`z-10`) so it pushes later content down instead of covering it.
- Page-specific components (used by only one route) live next to the route's `page.tsx`, not here.
- `button.test.tsx` is an example of a unit test for a UI primitive — follow that pattern when adding new ui/ components.
- New components with distinct visual states (dialogs, multi-step flows) must be covered by a Playwright visual snapshot — see `.claude/rules/e2e.md` for the authoritative rule.

## Header left control (burger vs back)

Pages don't choose it — `AppLayout` derives it from the URL with `backHrefFor` (`@/lib/navigation`). The burger shows on every drawer destination and on a section's direct detail page (`/lists/12`, `/recipes/3`, `/inventory/boxes/5`); everything else — create/edit forms, settings, sub-pages of a detail — gets a back arrow. The arrow goes through `useSmartBack`, so the computed parent href is only the fallback when there's no in-app history.

- **A new route needs no wiring** unless it breaks the rules: a new drawer section belongs in `MENU_PATHS` (and `MENU_DETAIL_PATTERNS` if its detail is `/<section>/<id>`), and a URL segment with no page of its own (`/renovation/1/rooms`) in `NON_PAGE_PATTERNS`, or the fallback href 404s. Add a case to `navigation.test.ts` either way.
- **Don't reintroduce per-page `setLeftAction`.** It used to exist, and list/recipe/note detail pages showed a back arrow while bill/storage detail pages showed the burger.
- **Edit modes need their own way out.** With the burger on `/lists/12`, the back arrow no longer exits `?edit=true`, so every list's edit mode registers a "Done" FAB action, and so does the recipe page's (`recipes/[id]/page.tsx`, same back-vs-replace logic as lists). A future in-page edit mode must offer an exit the same way.

## Page actions (`FloatingActions`, `HeaderMenu`)

Every page splits its actions in two places — never icon buttons in the header:

- **Floating action button (bottom right)** — what the user does *with* the page's thing: New …, Add to …, Complete/Close list, Edit …, Start cooking. Register them with `usePageActions([...])` (`@/hooks/usePageActions`); `AppLayout` renders `FloatingActions` once. One action shows as a labelled pill; 2–4 collapse behind a round + (`aria-label="Page actions"`) that fans out labelled round buttons. Keep it to 4. `primary: true` sorts an action nearest the thumb with the coral accent — use it for the action the page exists to finish (Complete list).
- **Header ⋮** — what they do *to* it: rename, convert, share, settings, print, and delete last (destructive items get a separator and red text). Use `setHeaderActions(<HeaderMenu items={...} />)` for new menus; the inventory/renovation detail pages share `useDetailActions` (Edit in the FAB, Delete in ⋮).
- **None at all** on edit forms, wizards and the note editor — they have their own footers or nothing to act on, and a FAB over a text editor covers what you're typing.

Things that are easy to get wrong:

- **Several components can contribute at once.** Actions are registered per calling component (`useId`), merged, primary first — a list page registers "Edit items" while its view registers "Complete list" (shopping lists only once something is checked and ≤ `MAX_UNCHECKED_FOR_COMPLETE` rows remain, so a fresh list opens on a one-tap "Edit items" pill). Nothing overwrites anyone else's, and unmounting removes only your own.
- **Pass fresh arrays freely, but the label is the key.** `usePageActions` re-registers only when something visible changes (label, href, disabled, disabledReason, primary, icon name) and always calls the latest `onSelect`, so inline closures are fine. Labels must be unique on a page.
- **Labels are visible text now, not just an `aria-label`.** Write them as a person would say them ("New bill", not "Add" or "Create bill"), and check they don't collide with a form button on the next page (`bills/new` submits with "Add bill", which is why the FAB says "New bill").
- **The bottom-right corner is taken.** `AppLayout` pads `<main>` by `pb-24` whenever actions exist so the last row isn't covered; toasts are `top-center` below the header; the food plan's "Today" pill moved bottom-left; and the FAB lifts itself above the cooking-mode bar (`useCookingDrawerVisible`). Don't add another `fixed bottom-* right-*` element — make it an action.
- **Testing:** `renderWithClient` renders `FloatingActions`, so page tests query actions by role. A dial hides its items until expanded — call `expandPageActions(user)` from `@/__tests__/utils/test-utils` first. In Playwright use the `PageActions` page object (`e2e/pages/PageActions.ts`), which retries because a page's FAB can change shape while it loads (a list shows a lone "Edit items" until its items arrive, then becomes a dial).

## Recipe edit mode (`app/recipes/[id]/RecipeEditMode.tsx`)

Built phone-first: a photo strip, then cards (details, tags, ingredients, steps) that sit side by side from `lg`. Everything still saves on blur, so "Done" only leaves the mode (it blurs the focused field first, so the last edit is sent).

- **Ingredients are edited in a bottom sheet, not inline.** A row is one button (name + an amount/unit pill) that opens `IngredientSheet` in edit mode (Save, Remove); "Add ingredient" opens it in add mode, which stays open and refocuses the name so several can be added in a row. The old inline row (grip + name + qty + unit + trash) left the name a few characters wide on a phone. Mount the sheet with a fresh `key` per opening — it seeds its fields from `initial` once.
- **No `min` on the sheet's amount field.** Native constraint validation would block the submit before the inline "Amount must be…" error can render (form validation is never a toast, and a native bubble is no better).
- **Fields share `recipeEditStyles.ts`:** 44px tall, `text-base` below `sm` (iOS zooms on focus under 16px) and `min-w-0` so grid/flex rows shrink instead of overflowing — the old cook-time/servings row pushed past the screen edge. Override with `cn()`, not string concatenation, or conflicting utilities (`text-base` vs `text-lg`) fight by stylesheet order.
- **Steps are auto-growing textareas** (`useAutoGrow`): Enter saves, Shift+Enter adds a newline.
- Visual coverage: `recipe-detail-edit-mode`, `recipe-detail-edit-mode-desktop`, and the two sheet states `recipe-edit-add-ingredient-sheet` / `recipe-edit-edit-ingredient-sheet` (viewport, not full page — a fixed sheet over a full-page capture stretches the overlay).

## Home page edit mode (`home/`)

The home page's ⋮ → "Customize home page" switches it into edit mode in place (there is no separate preferences page any more): `EditableHomeCards` renders **every** card, hidden ones dimmed, as a live preview inside an `inert` wrapper, with a visibility switch and drag handle overlaid top-right. Each change saves immediately through `useUpdateHomeCardPreferences`; "Done" just leaves the mode. Hidden cards are always kept below the visible ones (`hiddenLast`, applied on entering edit mode and after every toggle or drop) — they don't render outside edit mode, so their position among visible cards has no meaning.

- **A new home card must wrap its header action in `HomeCardAction`.** In edit mode it keeps the action's space but hides it, so the overlaid switch/handle sit where it was and the card doesn't change height. A card that returns `null` in some state (Bills with no bills) must check `useHomeCardEditing()` and render a placeholder instead, or there's nothing to drag.
- **Collapse-while-dragging deliberately uses no `DragOverlay`.** Every card shrinks to its header once a drag starts. `DragOverlay` sizes itself from the active node's rect *at drag start*, so it would stay full-height and throw off `closestCenter`; without it dnd-kit compensates for the active node's rect changing, and `MeasuringStrategy.Always` re-measures the shrunken droppables.
- **Toggling slides cards to their new place; drops don't get that animation.** `useToggleSlide` (in `EditableHomeCards.tsx`) records card positions only when `capture()` is called right before a toggle. The generic `useFlipAnimation` would also fire on every drop and fight dnd-kit's own drop animation. Card frames need a solid `bg-background` so a sliding card covers the one it passes instead of showing through it.
- **Visual coverage is `home page - edit mode`** (`home-edit-mode.png`): a reordered layout with one hidden card, so a change to the frame, toolbar or hidden-last order shows up there.
- **Drag order isn't unit-testable.** jsdom has no layout, so the keyboard sensor finds no neighbour to move to. The Jest tests cover the toggle/save/Done flow; drag was verified with a real mouse drag in a local Playwright run.

## Theme ("octopus")

The look lives almost entirely in `src/app/globals.css`, and mostly **not** in the shadcn tokens — the app styles itself with `gray-*`/`blue-*` utilities, so the theme works by re-pointing those scales in `@theme`:

- `gray-*` is an ink-tinted neutral scale and `blue-*` is the ink-violet brand colour. Keep writing `gray-*`/`blue-*` in components; don't hard-code hex values or reach for `indigo`/`violet`, which are *not* remapped and will look off-palette.
- Every named radius (`rounded-sm` … `rounded-3xl`) is 4px. `rounded-full` is deliberately untouched — pills, avatars and badges stay round.
- `shadow-2xs/xs/sm` are flattened to nothing; surfaces get a border instead (`border border-gray-200 dark:border-gray-700`). Bigger shadows are kept for things that float (dialogs, menus, toasts). Don't use `shadow-lg` on an in-page card.
- Fonts are self-hosted via `@fontsource-variable/{inter,space-grotesk}` (imported in `layout.tsx`); `h1`–`h3` get Space Grotesk from a base-layer rule, so a heading needs no font class.
- **The header is an ink bar in both schemes**, and `.app-header` force-sets the colour of buttons, links and icons inside it (unlayered, so it beats their `text-gray-*`). Anything passed through `setHeaderActions` inherits that — don't fight it with per-page colours. Inputs inside the header are left alone.
- **One colour per kind of thing** comes from `@/lib/kinds.ts` (`KIND_TEXT`, `KIND_EDGE`, `ROUTE_KIND`) over the `--kind-*` tokens. Currently used by the home cards (heading icon + left edge) and the navigation drawer's icons. Use the maps rather than building `text-kind-${kind}` strings — Tailwind can't see interpolated class names.
- **Status colours are the only off-brand hues allowed**: green = success/on track, amber = warning (offline, failed load, over budget, pending, expiring), red = destructive/error. Don't use orange, purple or yellow as decoration — pick a kind colour, `coral`, or brand `blue-*`, and put any accent reused across files in `lib/kinds.ts` (`BILL_PAYMENT`, `COOKING`, `SELECTED_SEGMENT`, …).
- The header's coral rule is 2px, and a thin band like that falls under the visual suite's 2% diff threshold. A theme change that only touches small areas will **not** regenerate baselines on its own — delete the affected PNGs (see the root CLAUDE.md gotcha).

## Inventory photos (`inventory/`)

Attachments split across four components. All four are presentational — each detail page owns the attachment hooks (list/upload/download/delete) for *its* entity and passes the results down, so no component knows whether it's attached to an item, a box or a place.

- `InventoryPhotoGallery` — the hero at the top of every item/box/place page. Swipes between photos in place, opens `InventoryPhotoViewer` on tap, and carries the `AddPhotoMenu` overlay (or a dashed empty-state placeholder when there are no photos yet).
- `InventoryPhotoViewer` — fullscreen lightbox: swipe, arrow keys, prev/next buttons (`sm:` and up only — phones swipe), delete the photo on screen, and close itself when the last one goes. Mount it **keyed by the tapped index** and only while open; that's what resets the strip without syncing state back through an effect (`react-hooks/set-state-in-effect` is an error here, not a warning).
- `PhotoStrip` / `PhotoIndicators` — the shared scroll-snap mechanics behind both. CSS `snap-x snap-mandatory` on an `overflow-x-auto` flex row gives touch swipe, trackpad and scrollbar behaviour with **no carousel dependency**; the active index comes from `Math.round(scrollLeft / clientWidth)` in an `onScroll` handler. Guard `clientWidth === 0` and a missing `scrollTo` — jsdom has neither.
- `InventoryDocuments` — manuals/receipts/warranty docs only (everything whose `kind` isn't `Photo`), with the kind-picker dialog on upload.
- `AddPhotoMenu` — dropdown with **Take photo** and **Choose from library**, backed by two hidden inputs. They have to be two: `capture="environment"` forces the camera and cannot be combined with `multiple`, so only the library picker is multi-select. Library files upload sequentially, one request each.

Two things worth knowing when touching these:

- **Photos render `url`, not `thumbnailUrl`.** The API returns both (`InventoryAttachmentMapping`): a 300×300 `fill` thumbnail and a 1920×1080 `fit` render. The old banner stretched the 300px one across the full page width; the gallery uses `url`. `thumbnailUrl` is for the 40×40 slot in `InventoryRow`, fed by the list endpoints' own `thumbnailUrl` field rather than a per-row attachments call.
- **Tapping a slide scrolls the hero too.** The slide is a `<button>`, so clicking it natively scrolls it into view and the hero's index follows the viewer's. Harmless, but it means a Playwright assertion on the counter or dots must be scoped to `getByRole("dialog")` or it hits two elements.

## Rich text (`notes/`)

The note editor is Tiptap (ProseMirror). `NoteWorkspace` is the whole note screen — both `/notes/new` and `/notes/[id]` render it — and it has no Save or Cancel button: the title sits in the app header, everything below the header is the editor, and `useNoteAutosave` (see `src/hooks/agent.md`) persists as the user writes. Rules that keep it manageable:

- **One schema, two modes.** `NoteEditor` (editable) and `NoteContentView` (read-only, used when offline) both build from `noteExtensions` in `@/lib/notes/extensions`. Never hand-render the stored JSON — registering a node in that array is what makes it render in both modes, and it is the extension point for referencing other entities — `ListEmbed` (`@/lib/notes/listEmbed`) is the built example, and a future `entityReference` node linking to a recipe would follow the same shape (inline, atomic, `attrs: { entityType, entityId, label }`, no text child — the shape the backend's `NoteContent.ExtractPlainText` already flattens into the search index). Because one array serves both modes, **a node view must tolerate `editor.isEditable === false`**: `EmbeddedListNodeView` keys its interactivity off exactly that.
- **Always load the editor via `next/dynamic` with `ssr: false`.** ProseMirror constructs against the DOM, so a server render throws; `useEditor` also needs `immediatelyRender: false` under the App Router or the first client render mismatches. Lazy loading additionally keeps ~200 KB off the notes list and home card, which render server-provided plain-text snippets and never need the editor.
- **`NoteEditor` reads `value` once, on mount.** A background refetch (autosave invalidates `["note", id]` on every save) must not clobber in-flight edits, so the detail page keys the workspace on the note id to load a different note.
- **The toolbar must read editor state through `useEditorState`, never during render.** `useEditor` defaults `shouldRerenderOnTransaction` to `false` in Tiptap v3, and moving the caret changes no React state — so `editor.isActive(...)` read straight in the render body goes stale the moment the selection moves without an edit. That is invisible for `aria-pressed` but fatal for `NoteEditorToolbar`'s second row, which appears only while the caret is inside a table. `useEditorState` subscribes to the editor's `transaction`/`update` events and deep-compares its selector result, so it re-renders when a flag actually flips rather than on every keystroke. It also means a stubbed `Editor` in Jest needs `on`/`off` methods or the toolbar throws on render.
- **Table controls are a sibling `role="toolbar"`, not a nested one.** Nesting one `toolbar` role inside another is invalid ARIA, and keeping them siblings leaves the existing `getByRole("toolbar", { name: "Formatting" })` locators working. The row is gated on `isActive("table")`; the sticky bar grows by a row when the caret enters a table, which is accepted rather than reserved for, since an always-present empty band would sit above every note.
- **Column resizing is off, and that is what gives tables their scroll wrapper.** Tiptap's `Table` installs its own `TableView` node view (a `div.tableWrapper`) for exactly the *non*-resizable case — in the read-only renderer too — so `NOTE_PROSE_CLASSES` scrolls a too-wide table on `.tableWrapper`. Don't reach for prosemirror-tables' own `TableView`: that one is only constructed by the `columnResizing` plugin, which is never registered here. The editor surface also needs `min-w-0` (flex items default to `min-width: auto`, which would let a wide table stretch the column instead of scrolling inside it).
- **An embedded entity's state belongs in the API, not the document.** `listEmbed` stores only `{ listId, label }` and reads the live list through the ordinary React Query hooks, which is what keeps ticking an item off from producing a ProseMirror transaction — mirroring item state into `ContentJson` would dirty the note on every tap and fight `useNoteAutosave`. Never refresh `label` via `updateAttributes` for the same reason; it is a snapshot, and the fallback when the list has been deleted. The card itself (`EmbeddedListCard`) takes plain props and no Tiptap types, so it is testable without an editor — `EmbeddedListNodeView` is the thin adapter.
- **Toggling a list item is a full PUT.** `UpdateShoppingListItemRequest` carries `Name`/`IsChecked`/`Amount`/`Unit`, so a toggle that omits amount/unit silently wipes a shopping item's quantity. `GeneralChecklistView` gets away with passing nulls because General lists have none; anything that can show a Shopping list (the note embed) must forward the real values. `ChecklistItemRow` is the shared row both use.
- **Checked items sort most-recently-checked first**, not by their original position, so undoing a misclick is a tap on the top row instead of a hunt through the list. `sortMostRecentlyCheckedFirst`/`latestDate` in `@/lib/checklistOrder` order by `modifiedOn` (touched on every check/uncheck server-side), which survives a refetch or SSE sync — a purely local "just-toggled" ordering wouldn't. Applied in `GeneralChecklistView`, both of `ShoppingListView`'s sort modes (aggregating first means an `AggregatedItem` needs its own `modifiedOn`, taken as the latest across its underlying rows), and the note embed's `EmbeddedListItems`. The reorder is animated via `useFlipAnimation` (`@/hooks/agent.md`) — every animatable `<li>` needs a `data-flip-id`.
- **Printing goes through the live DOM, never a serialised copy.** The Print item in `NoteWorkspace`'s ⋮ menu just calls `window.print()`; the printed layout is the `@media print` block in `globals.css`, hooked on `.note-print-root` (the workspace root) and `.note-prose` (the marker class at the front of `NOTE_PROSE_CLASSES`). `generateHTML(doc, noteExtensions)` is **not** an alternative: `ListEmbed.renderHTML` emits an empty `div`, so a serialised note prints embedded lists as blank boxes — the rendered DOM is the only place they have contents. Three things that are easy to get wrong here:
  - **Dark mode is scoped to `screen` on purpose.** `prefers-color-scheme: dark` keeps matching while a page is printing, so both channels that carry dark styling — the `@custom-variant dark` override at the top of `globals.css` and the `:root` variable block below it — carry the `screen` media type to keep it off paper. A printout is always the light palette, so it looks the same whatever the device is set to. Anyone adding a third dark-mode channel must do the same; `note detail - print layout is light even in dark mode` in `e2e/visual.spec.ts` is the regression test, and it compares print-in-dark against print-in-light rather than pinning colour literals (`text-gray-900` serialises as `lab(...)`).
  - **No `!important` is needed.** Tailwind emits utilities inside `@layer utilities`, and unlayered rules outrank every layered one regardless of specificity. Inheritance is the exception — a `text-sm` on the element itself still beats an inherited size — which is why the print type rules use two-class selectors through `.note-prose`, and why sizes are in `pt` (defined against the page, so a phone and a laptop print alike).
  - **Don't rely on a background to carry meaning.** Whether background colours print at all depends on the browser and the user's "Background graphics" setting, so the print block explicitly clears the three that mattered (`th`, `pre`, the embed card header) and lets borders and weight do the work instead. `print-color-adjust: exact` would fix it the other way and flood the page with ink.
- **Mock the editor in Jest.** jsdom lacks the layout APIs ProseMirror calls (`Range.getClientRects` and friends), so component tests `jest.mock("./NoteEditor")` and replace it with a button that fires `onChange` with a staged document — see `NoteWorkspace.test.tsx`. Editor behaviour itself is covered by the Playwright visual specs. Note that unmounting flushes a pending autosave, so such a suite must `jest.clearAllMocks()` in `beforeEach`, not `afterEach` — the previous test's teardown lands a save while `afterEach` is still running.

### Full-height pages

`AppLayout` is a flex column (`min-h-screen`) whose `<main>` is `flex flex-1 flex-col`, so a page that should fill the viewport uses `flex-1` rather than a `calc(100dvh - …)` guess. Don't reintroduce the guess: the header is **57px**, not the 56px its `h-14` suggests, because of its bottom border — subtracting `3.5rem` leaves the page 1px scrollable.

## Bills detail page

`bills/[id]/page.tsx`'s summary card shows one current amount, computed server-side from the *most recent price history entry* (`BillHelpers.ToBillResponse` in the backend). `BillPriceHistorySection` is that price history's "how it got there" log — every recorded price change, newest first.

**There used to be a second, parallel history here — don't reintroduce it.** An earlier iteration of this feature also had `BillAmountEntry` ("amount entries": what was actually paid each period, for a `HasVariableAmount` bill) shown alongside price history behind a tab switch. It was removed at the user's request: `currentAmount` and every spend total (home card, bills list, monthly equivalent — see `GetBillSummaryQuery` in the backend) were *always* computed from price history alone, so amount entries never fed into anything else in the app — it was a second, disconnected log that looked like it should relate to the first but didn't, and the two together read as confusing/redundant rather than as intentionally different concepts. If a future request wants to track period-to-period amount variation again, make it feed the numbers that already exist (current amount, summary totals) rather than sitting beside them unconnected.

## Failed loads are never empty states (`LoadErrorState`)

A React Query result with no data looks identical whether the household owns
nothing or the request failed — both are `data === undefined`. Rendering the
empty state for both is how a connectivity problem came to read as "No notes
yet" on the home page, with nothing on screen saying a load had failed. Rules:

- **Check for a failed load before the empty state, everywhere data is listed.**
  `loadFailure(...)` from `@/lib/queryState` folds one or more query results
  into `{ failed, isRetrying, retry }`; render `<LoadErrorState what="notes" …>`
  when `failed`, and guard the empty state on `!failed` so the two can't stack.
- **`failed` covers two states, not one.** An errored query, and a query React
  Query *paused* because the browser went offline before it ever ran (default
  `networkMode: "online"` — neither loading nor empty). `LoadErrorState` reads
  `useOnlineStatus()` itself and swaps the explanation, which is why callers
  don't branch on offline: the old per-card `!isOnline && !data` checks were
  exactly that branch, duplicated.
- **Cached data beats an error.** A query holding data from the persisted
  offline cache is not `failed` — showing something stale beats showing a
  warning instead of it.
- **A card that hides itself when empty must not hide on failure.** `BillsCard`
  returns `null` for a household with no bills; on a failed load it renders the
  section with the error instead, because disappearing is indistinguishable
  from "you have no bills".
- **`ListItemsStatus` takes the query, not `isLoading`/`error` booleans.** Those
  two flags cannot express a paused query, so a cold offline open of a list this
  device had never loaded rendered *nothing at all*: not loading, not errored,
  and `isEmpty` false because `items` was `undefined` rather than `[]`. It is the
  shared status block for all four list views (shopping/general × view/edit), so
  the fix covers them together.
- Offline support for lists is unaffected by any of this: the persisted cache
  means a list opened before still has `data`, so it renders its items (and the
  item outbox still queues writes) rather than a failure. The error only appears
  when there is genuinely nothing cached.
- Visual coverage lives in three snapshots — `home-load-error` (card context),
  `notes-load-error` (page context, with the retry button) and
  `list-detail-items-load-error` (the list body). Reuse the component rather than
  adding a per-page variant, and those keep covering it.

## Toast usage rules (sonner)

A toast's only job is to communicate an outcome the user **cannot otherwise see on screen**. Mutations run through React Query with invalidation/optimistic updates, so after an add/edit/remove the changed row is already visible — a success toast there just repeats the screen. Before adding `toast.success(...)`, apply the decision test:

> *After this action, does the screen already show the outcome — an inline row/value update, a dialog/sheet closing, or navigation to a page that reflects it?* **Yes → no success toast. No → toast.**

**Show a toast — three cases only:**
- **Errors / failures** that aren't otherwise visible (network error, rejected mutation, offline-sync failure). Keep essentially every `toast.error` on an async operation. (Exception: pre-submit *validation* — see below.)
- **Out-of-band success** — the result lands somewhere the user isn't looking, or the current screen can't reflect it: copied to clipboard; applied to a different surface ("Ingredients added to shopping list", "Added to food plan"); share links; import/export and other file/background jobs; a destination screen that doesn't reflect the action (register → login). An explicit whole-form **Save** with no visible delta (profile name/password, food-plan settings) also counts — the field already held the value, so the toast is the only confirmation.
- **Destructive / terminal confirmation** — an action that removes a whole entity or ends a flow and navigates away: "Recipe deleted", "List deleted", "Bill deleted", "List closed", "Shopping list completed!", "Household deleted". A delete of a **row in a list you're still viewing** does NOT qualify (the row vanishing is the feedback) — no toast.

**Never toast:**
- **Visible inline result** — an add/edit/remove whose row or value updates in the current view.
- **Screen already changes** — a dialog closes on success, or navigation lands on a page showing the result.
- **Form validation** — use an inline field error message (`<p role="alert" className="text-sm text-red-600 dark:text-red-400">`) and keep native `required`, never a toast. Auth pages (login, register) surface *all* errors inline, including the async auth failure; in-app forms keep validation inline but may toast the async outcome.

## NotificationBadge / SendNotificationDialog

`NotificationBadge` is the unread-count pill, and it is **not a control**. There
used to be a `NotificationBell` link of its own in `AppLayout`'s header; it put
a notification affordance on every authenticated page for something most visits
never act on, so the count now decorates two things that are already there — the
burger button, and the drawer's Notifications entry — and the header carries no
extra icon.

Two consequences worth knowing:

- **The count is still fetched on every authenticated page**, since `AppLayout`
  itself calls `useUnreadNotificationCount`. `**/api/notifications/unread-count**`
  must therefore stay mocked in `setupApiMocks` — unmocked, the request never
  settles and `networkidle` never resolves on any page — and the visual spec's
  default mocks return `0` on purpose so the badge doesn't alter ~130 unrelated
  baselines (two dedicated tests cover the badged states).
- **The count belongs to the host control's accessible name, never the badge.**
  The badge is always `aria-hidden`; the burger reads "Open menu, 4 unread
  notifications" and the drawer entry "Notifications, 4 unread". A badge
  announced on its own is a stray "4", and keeping the number in the name leaves
  the badge free to abbreviate (`99+`). Note the burger's name is therefore
  *dynamic* — a selector matching it exactly (`{ name: "Open menu" }` in RTL)
  breaks as soon as something is unread.

One thing the move gives up on purpose: pages that show a back arrow instead of
the burger (see "Header left control" below) show no badge at all. Those are
nested pages reached from somewhere that did show it.

`SendNotificationDialog` is one of the legitimate `toast.success` cases under
the toast rules: the sender is excluded from their own announcement, so nothing
on their screen changes. The toast reports the recipient *count*, which is the
part they can't see — and it's lower than the member count when someone has
switched announcements off.

## PushNotificationCard

This device's subscription, shown above the per-category switches on
`/notifications/settings` because it answers a different question: the switches
decide *what* you'd be notified about, this decides whether *this browser* gets
woken at all.

It renders nothing for `loading` and `unavailable` — a disabled control
explaining a server-side configuration gap is noise, not information — and
renders an explanation with **no button** for `denied` and `unsupported`, since
a blocked site can't re-prompt from script and an unsupported browser never
could. Only `off`/`on` get an actionable control.

The per-category "also notify this device" switches appear only once the device
is actually subscribed, and are **disabled while that category's in-app switch
is off**: push narrows in-app, so with no notification there is nothing to push
and an enabled switch would imply otherwise.
