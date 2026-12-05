/**
 * Visual Snapshot Tests
 *
 * These tests capture screenshots of each page in key UI states and compare
 * them against stored baseline images. This makes it easy to review UI changes
 * in pull requests without running the application locally.
 *
 * ## Workflow
 *
 * 1. **Generate / update baselines** (run once after an intentional UI change):
 *    ```
 *    npm run test:e2e:visual:update
 *    ```
 *    Commit the generated/updated PNG files inside `e2e/snapshots/`.
 *
 * 2. **Verify no regressions** (run on CI or before a PR):
 *    ```
 *    npm run test:e2e:visual
 *    ```
 *    The test fails if any screenshot differs from its baseline by more than the
 *    configured threshold.
 *
 * ## Prerequisites
 *
 * A running frontend (and the Aspire app host) is required, exactly like the
 * other E2E tests. Set up `.env.e2e` (copy from `.env.e2e.example`) and ensure
 * the app is running before executing these tests.
 *
 * All backend API calls are intercepted and replaced with deterministic mock
 * data so that screenshots are stable across environments and over time.
 */

import { test, expect, Page, Route } from "@playwright/test";
import { PageActions } from "./pages/PageActions";

// ---------------------------------------------------------------------------
// Fixed clock date – keeps date-sensitive UI strings consistent across runs.
// 2025-01-15 is a Wednesday, giving us a full Mon–Sun week to populate.
// ---------------------------------------------------------------------------
const FIXED_DATE = new Date("2025-01-15T10:00:00");

// A 1x1 transparent PNG as a data URI — renders deterministically with no
// network request, unlike a real image URL that would need mocking too.
const PLACEHOLDER_IMAGE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

// ---------------------------------------------------------------------------
// Mock data
// ---------------------------------------------------------------------------

const mockShoppingLists = [
  { id: 1, name: "Weekly Groceries", uncheckedItemCount: 5, deletedOn: null, type: 1 },
  { id: 2, name: "Party Supplies", uncheckedItemCount: 2, deletedOn: null, type: 1 },
  { id: 3, name: "Hardware Store", uncheckedItemCount: 0, deletedOn: null, type: 0 },
];

const mockGeneralList = { id: 3, name: "Hardware Store", uncheckedItemCount: 0, deletedOn: null, type: 0 };

// A list created from a template — carries sourceTemplateId so the detail page
// renders the "From template: …" indicator (resolved against mockListTemplates).
const mockListFromTemplate = { id: 4, name: "Beach Trip", uncheckedItemCount: 6, deletedOn: null, type: 0, sourceTemplateId: 101 };

const mockListTemplates = [
  { id: 101, name: "Vacation Packing", type: 0, itemCount: 8, createdOn: "2024-06-01T00:00:00Z", modifiedOn: null },
  { id: 102, name: "Weekly Groceries", type: 1, itemCount: 12, createdOn: "2024-06-01T00:00:00Z", modifiedOn: null },
];

const mockShoppingListItems = [
  { id: 1, listId: 1, name: "Milk", amount: null, unit: null, isChecked: false, completedOn: null, addedByRecipe: null, shoppingListId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 2, listId: 1, name: "Bread", amount: 2, unit: "loaves", isChecked: true, completedOn: null, addedByRecipe: null, shoppingListId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 3, listId: 1, name: "Eggs", amount: 12, unit: null, isChecked: false, completedOn: null, addedByRecipe: "Pasta Carbonara", shoppingListId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 4, listId: 1, name: "Spaghetti", amount: 500, unit: "g", isChecked: false, completedOn: null, addedByRecipe: "Pasta Carbonara", shoppingListId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 5, listId: 1, name: "Chicken breast", amount: 600, unit: "g", isChecked: false, completedOn: null, addedByRecipe: "Chicken Stir Fry", shoppingListId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 6, listId: 1, name: "Eggs", amount: 6, unit: null, isChecked: false, completedOn: null, addedByRecipe: "Chicken Stir Fry", shoppingListId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
];

// A shopping list straight after it was written: nothing checked, nothing from
// a recipe, and more rows than "Complete list" waits for.
const mockFreshShoppingListItems = ["Milk", "Bread", "Bananas", "Coffee", "Butter", "Yoghurt"].map(
  (name, index) => ({
    id: 20 + index, listId: 1, name, amount: null, unit: null, isChecked: false, completedOn: null,
    addedByRecipe: null, shoppingListId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null,
  })
);

// Add-box typeahead for list 1, already ranked as the server would (match, then
// times added). "Milk" is on mockShoppingListItems, so the page filters it out
// even though the mock returns it — the same belt-and-braces the real UI keeps.
const mockItemSuggestions = [
  { recommendationId: 4, name: "Butter", suggestedAmount: 1, suggestedUnit: "pk", timesAdded: 9 },
  { recommendationId: 20, name: "Bananas", suggestedAmount: 6, suggestedUnit: null, timesAdded: 7 },
  { recommendationId: 21, name: "Coffee", suggestedAmount: 500, suggestedUnit: "g", timesAdded: 5 },
  { recommendationId: 1, name: "Milk", suggestedAmount: 2, suggestedUnit: "L", timesAdded: 4 },
  { recommendationId: 22, name: "Oat milk", suggestedAmount: 1, suggestedUnit: "L", timesAdded: 2 },
];

const mockGeneralChecklistItems = [
  { id: 10, name: "Buy nails", amount: null, unit: null, isChecked: false, completedOn: null, shoppingListId: 3, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 11, name: "Get a hammer", amount: null, unit: null, isChecked: true, completedOn: null, shoppingListId: 3, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 12, name: "Measure twice", amount: null, unit: null, isChecked: false, completedOn: null, shoppingListId: 3, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
];

const mockGeneralChecklistItemsAllChecked = [
  { id: 10, name: "Buy nails", amount: null, unit: null, isChecked: true, completedOn: null, shoppingListId: 3, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 11, name: "Get a hammer", amount: null, unit: null, isChecked: true, completedOn: null, shoppingListId: 3, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 12, name: "Measure twice", amount: null, unit: null, isChecked: true, completedOn: null, shoppingListId: 3, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
];

// Checked items carry distinct modifiedOn timestamps to lock in "most recently
// checked first" ordering — undoing a misclick is a tap on the top row.
const mockGeneralChecklistItemsMultiChecked = [
  { id: 10, name: "Buy nails", amount: null, unit: null, isChecked: true, completedOn: null, shoppingListId: 3, createdOn: "2025-01-14T00:00:00Z", modifiedOn: "2025-01-14T09:00:00Z" },
  { id: 11, name: "Get a hammer", amount: null, unit: null, isChecked: false, completedOn: null, shoppingListId: 3, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 12, name: "Measure twice", amount: null, unit: null, isChecked: true, completedOn: null, shoppingListId: 3, createdOn: "2025-01-14T00:00:00Z", modifiedOn: "2025-01-14T11:00:00Z" },
];

const mockBills = [
  {
    id: 1,
    name: "Netflix",
    frequency: 1,
    isAutomated: true,
    currentAmount: 15.99,
    monthlyEquivalent: 15.99,
    priceIncreased: false,
    category: "Entertainment",
    vendorId: null,
    vendorName: null,
    locationId: null,
    locationName: null,
    managementUrl: null,
    notes: null,
    createdOn: "2024-01-01T00:00:00Z",
    modifiedOn: null,
  },
  {
    id: 2,
    name: "Electricity",
    frequency: 1,
    isAutomated: false,
    currentAmount: 89.5,
    monthlyEquivalent: 89.5,
    priceIncreased: true,
    category: "Utilities",
    vendorId: null,
    vendorName: null,
    locationId: null,
    locationName: null,
    managementUrl: null,
    notes: null,
    createdOn: "2024-01-01T00:00:00Z",
    modifiedOn: null,
  },
];

const mockBillSummary = {
  totalBills: 2,
  totalMonthlyEquivalent: 105.49,
  automatedCount: 1,
  manualCount: 1,
  totalCurrentMonthAmount: 105.49,
  totalCurrentYearAmount: 1265.88,
};

const emptyBillSummary = {
  totalBills: 0,
  totalMonthlyEquivalent: 0,
  automatedCount: 0,
  manualCount: 0,
  totalCurrentMonthAmount: 0,
  totalCurrentYearAmount: 0,
};

// A recurring bill with a price-history entry that has an EndDate range.
const mockRecurringBillWithPriceRange = {
  id: 5,
  name: "Electricity",
  frequency: "Monthly",
  isAutomated: true,
  isRecurring: true,
  currentAmount: 92.3,
  monthlyEquivalent: 92.3,
  priceIncreased: false,
  category: "Utilities",
  vendorId: null,
  vendorName: null,
  locationId: null,
  locationName: null,
  managementUrl: null,
  notes: null,
  createdOn: "2024-01-01T00:00:00Z",
  modifiedOn: null,
};

const mockBillPriceRangeHistory = [
  {
    id: 1,
    billId: 5,
    amount: 90,
    effectiveDate: "2025-01-01T00:00:00Z",
    endDate: "2025-12-31T00:00:00Z",
    notes: null,
    previousAmount: null,
    createdOn: "2025-01-01T00:00:00Z",
    modifiedOn: null,
  },
];

const mockRecipes = [
  { id: 1, name: "Pasta Carbonara", createdOn: "2024-01-01T00:00:00Z", modifiedOn: null },
  { id: 2, name: "Chicken Stir Fry", createdOn: "2024-01-01T00:00:00Z", modifiedOn: null },
  { id: 3, name: "Beef Tacos", createdOn: "2024-01-01T00:00:00Z", modifiedOn: null },
];

const mockFoodPlanSettings = {
  activeDays: 127, // all seven days
  userId: 1,
};

const mockHomeCardPreferences = [
  { cardKey: "foodplan", sortOrder: 0, isVisible: true },
  { cardKey: "lists", sortOrder: 1, isVisible: true },
  { cardKey: "bills", sortOrder: 2, isVisible: true },
  // Renovation is on by default for new users, so the default home snapshots show it.
  { cardKey: "renovation", sortOrder: 3, isVisible: true },
];

// Cross-entity search results (GET /api/search) — one navigable (Recipe) and
// one non-navigable (InventoryItem, no frontend detail page yet) result.
const mockSearchResults = [
  { entityType: "Recipe", entityId: 1, title: "Pasta Carbonara", snippet: "Classic Italian." },
  { entityType: "Note", entityId: 1, title: "Wifi password", snippet: "Guest network, no password" },
  { entityType: "InventoryItem", entityId: 3, title: "Flour", snippet: "5kg bag, pantry shelf" },
];

// Notes list rows (GET /api/notes) — summaries only, no editor document.
const mockNotes = [
  {
    id: 1,
    title: "Wifi password",
    snippet: "Guest network, no password. Main network: see the router label.",
    createdOn: "2025-01-10T09:00:00Z",
    modifiedOn: "2025-01-14T18:30:00Z",
  },
  {
    id: 2,
    title: "Holiday packing",
    snippet: "Passports, chargers, swimwear, sun cream, the good camera",
    createdOn: "2025-01-08T09:00:00Z",
    modifiedOn: null,
  },
  {
    id: 3,
    title: "Plant watering",
    snippet: "Ferns twice a week, cactus once a month",
    createdOn: "2025-01-05T09:00:00Z",
    modifiedOn: null,
  },
];

// A single note including its Tiptap document (GET /api/notes/{id}), covering
// each block type the editor's toolbar can produce so the rendered typography
// is what the snapshot actually checks.
const mockNoteDetail = {
  id: 1,
  title: "Wifi password",
  contentJson: JSON.stringify({
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Guest network" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Network name is " },
          { type: "text", marks: [{ type: "bold" }], text: "Anything-Guest" },
          { type: "text", text: " — no password needed." },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Router is in the hallway cupboard" }] }],
          },
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Reboot it if the lights go red" }] }],
          },
        ],
      },
      {
        type: "blockquote",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Main network password is on the router label." }] }],
      },
    ],
  }),
  contentText: "Guest network Network name is Anything-Guest — no password needed.",
  createdOn: "2025-01-10T09:00:00Z",
  modifiedOn: "2025-01-14T18:30:00Z",
};

// A note whose body includes an image, to cover image rendering in the editor.
const mockNoteDetailWithImage = {
  id: 3,
  title: "Plant watering",
  contentJson: JSON.stringify({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text: "Watering schedule, with a photo of the setup:" }],
      },
      { type: "image", attrs: { src: PLACEHOLDER_IMAGE, storageKey: "notes/plant-setup.png" } },
    ],
  }),
  contentText: "Watering schedule, with a photo of the setup:",
  createdOn: "2025-01-05T09:00:00Z",
  modifiedOn: null,
};

// A note whose body includes tables: a plain one, and a six-column one that is
// wider than the phone viewport, so the snapshot covers the wrapper's
// horizontal scroll as well as ordinary table typography.
/** Serves one note fixture from `GET /api/notes/{id}`, leaving other verbs to the default mocks. */
const routeNoteDetail = (page: Page, note: object) =>
  page.route(/\/api\/notes\/\d+$/, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: note });
    } else {
      route.continue();
    }
  });

const mockNoteDetailWithTable = {
  id: 4,
  title: "Camping kit",
  contentJson: JSON.stringify({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "What each of us is bringing:" }] },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Item" }] }] },
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Qty" }] }] },
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Who" }] }] },
            ],
          },
          {
            type: "tableRow",
            content: [
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Tent" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "1" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Alex" }] }] },
            ],
          },
          {
            type: "tableRow",
            content: [
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Stove" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "2" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Sam" }] }] },
            ],
          },
        ],
      },
      { type: "paragraph", content: [{ type: "text", text: "Meal plan:" }] },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Day" }] }] },
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Breakfast" }] }] },
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Lunch" }] }] },
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Dinner" }] }] },
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Driver" }] }] },
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Notes" }] }] },
            ],
          },
          {
            type: "tableRow",
            content: [
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Friday" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Porridge and coffee" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Sandwiches" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Chilli from the pot" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Alex" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Arrive before dark" }] }] },
            ],
          },
        ],
      },
    ],
  }),
  contentText: "What each of us is bringing: Item Qty Who Tent 1 Alex Stove 2 Sam",
  createdOn: "2025-01-06T09:00:00Z",
  modifiedOn: null,
};

// A note that embeds a list. The document stores only the reference — the card
// itself is rendered by a React node view that reads the real list through the
// checklist API (mocked above as "Weekly Groceries" / mockShoppingListItems).
const mockNoteDetailWithList = {
  id: 5,
  title: "Sunday prep",
  contentJson: JSON.stringify({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Pick these up on the way home:" }] },
      { type: "listEmbed", attrs: { listId: 1, label: "Weekly Groceries" } },
      { type: "paragraph", content: [{ type: "text", text: "Then start the dough." }] },
    ],
  }),
  contentText: "Pick these up on the way home: Weekly Groceries Then start the dough.",
  createdOn: "2025-01-07T09:00:00Z",
  modifiedOn: null,
};

// A note with no body, to cover the "nothing written yet" detail state.
const mockEmptyNoteDetail = {
  id: 2,
  title: "Holiday packing",
  contentJson: null,
  contentText: null,
  createdOn: "2025-01-08T09:00:00Z",
  modifiedOn: null,
};

// MCP access tokens (GET/POST /api/personal-access-tokens). The created
// token is a visibly fake value: the page shows it once, in full.
const mockPersonalAccessTokens = [
  {
    id: 1,
    name: "Claude on my phone",
    tokenPrefix: "anyt_3f9a2c",
    createdOn: "2025-01-10T09:00:00Z",
    lastUsedOn: "2025-01-14T18:30:00Z",
  },
];
const mockCreatedPersonalAccessToken = {
  id: 2,
  name: "Claude",
  tokenPrefix: "anyt_000000",
  createdOn: "2025-01-15T09:00:00Z",
  token: "anyt_" + "0".repeat(64),
};

// Household search index overview (GET /api/search/overview).
const mockSearchIndexOverview = {
  totalDocuments: 6,
  byType: [
    { entityType: "InventoryItem", count: 1 },
    { entityType: "Recipe", count: 3 },
    { entityType: "ShoppingList", count: 2 },
  ],
  lastIndexedOn: "2025-01-15T09:00:00Z",
};

// Entries spread across the week of 2025-01-13 (Mon) – 2025-01-15 (Wed, = FIXED_DATE)
const mockFoodPlanEntries = [
  { id: 1, date: "2025-01-13", name: "Pasta Carbonara", recipeId: 1, addedToShoppingListOn: null },
  { id: 2, date: "2025-01-14", name: "Chicken Stir Fry", recipeId: 2, addedToShoppingListOn: null },
  { id: 3, date: "2025-01-15", name: "Beef Tacos", recipeId: 3, addedToShoppingListOn: null },
];

const mockFoodPlanNotes = [
  { id: 1, date: "2025-01-13", note: "Meal prep day" },
];

// Ranked meal suggestions; reasons match a FIXED_DATE (mid-January) target.
const mockFoodPlanSuggestions = [
  { recipeId: 1, name: "Pasta Carbonara", score: 62.5, reasons: ["Last planned 5 weeks ago", "Planned 12 times"], lastPlannedOn: "2024-12-11", timesPlanned: 12 },
  { recipeId: 2, name: "Chicken Stir Fry", score: 48.1, reasons: ["Often planned in January"], lastPlannedOn: "2024-11-20", timesPlanned: 6 },
  { recipeId: 3, name: "Beef Tacos", score: 38.0, reasons: ["Matches 'vinter'"], lastPlannedOn: "2024-10-02", timesPlanned: 2 },
  { recipeId: 4, name: "Tomato Soup", score: 28.0, reasons: ["Not planned yet"], lastPlannedOn: null, timesPlanned: 0 },
];

const mockSeasonalTagRules = [
  { id: 1, keyword: "vinter", matchPrefix: false, months: 0b100000000011, boost: 10 },
  { id: 2, keyword: "jul", matchPrefix: false, months: 0b100000000000, boost: 15 },
  { id: 3, keyword: "jule", matchPrefix: true, months: 0b100000000000, boost: 15 },
];

const mockRecommendations = [
  // shoppingListId null = shared across every list; a number scopes it to one list.
  { id: 1, name: "Milk", isApproved: true, preferredUnit: null, categoryId: null, includeInSuggestions: true, shoppingListId: null },
  { id: 2, name: "Bread", isApproved: true, preferredUnit: "loaves", categoryId: null, includeInSuggestions: true, shoppingListId: null },
  { id: 3, name: "Eggs", isApproved: false, preferredUnit: null, categoryId: null, includeInSuggestions: true, shoppingListId: null },
  // Not present on list 1's mock items, so its suggestion is never filtered out.
  { id: 4, name: "Butter", isApproved: true, preferredUnit: null, categoryId: null, includeInSuggestions: true, shoppingListId: null },
  // Recipe-seeded: categorizable for sorting but hidden from autocomplete suggestions.
  { id: 5, name: "Boneless chicken breasts", isApproved: true, preferredUnit: null, categoryId: null, includeInSuggestions: false, shoppingListId: null },
  // List-specific suggestions: each shows its list's badge in the management UI.
  { id: 6, name: "Sausages", isApproved: true, preferredUnit: null, categoryId: null, includeInSuggestions: true, shoppingListId: 1 },
  { id: 7, name: "Balloons", isApproved: true, preferredUnit: null, categoryId: null, includeInSuggestions: true, shoppingListId: 2 },
];

// Optimal string alignment (Damerau) edit distance — used by the /search mock to
// mimic the backend's typo tolerance (a single edit, incl. transposition).
function editDistanceForMock(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

const mockUnits = [
  { id: 1, name: "g", householdId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 2, name: "kg", householdId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 3, name: "ml", householdId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
  { id: 4, name: "tbsp", householdId: 1, createdOn: "2025-01-14T00:00:00Z", modifiedOn: null },
];

const mockHouseholds = [
  { id: 1, name: "Smith Family", createdOn: "2024-01-01T00:00:00Z", role: "Owner" },
  { id: 2, name: "Work Team", createdOn: "2024-02-01T00:00:00Z", role: "Member" },
];

// ---- Storage (inventory) ----
// Two top-level places, one nested under the Summerhouse (so the hierarchy
// UI has something to show), three boxes and a spread of items covering
// every placement the UI distinguishes: in a box, loose in a place, and not
// placed at all.
const mockStoragePlaces = [
  { id: 1, name: "Basement storage room", parentId: null, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 2, name: "Summerhouse", parentId: null, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 3, name: "Under the bed", parentId: null, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 4, name: "Shed", parentId: 2, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
];

const mockStorageBoxes = [
  { id: 10, number: 1, storageUnitId: 1, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 11, number: 2, storageUnitId: 1, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 12, number: 3, storageUnitId: 2, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
];

const mockStorageItems = [
  { id: 100, name: "Christmas lights", description: "Two strings, warm white", boxId: 10, storageUnitId: 1, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 101, name: "Winter tyres", description: "Set of four, 205/55 R16", boxId: 10, storageUnitId: 1, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 102, name: "Paint tins", description: "Hallway white, half full", boxId: 11, storageUnitId: 1, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 103, name: "Step ladder", description: null, boxId: null, storageUnitId: 1, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 104, name: "Beach parasol", description: "Blue, one broken rib", boxId: 12, storageUnitId: 2, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 105, name: "Camping tent", description: "Four person", boxId: null, storageUnitId: null, householdId: 1, createdOn: "2024-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
];

// Photo attachments are shaped identically across items, boxes and places, so the
// per-test overrides below build them from one factory.
function mockPhotoAttachment(id: number, name: string, sortOrder = 0) {
  return {
    id,
    name,
    contentType: "image/jpeg",
    kind: "Photo",
    thumbnailUrl: PLACEHOLDER_IMAGE,
    url: PLACEHOLDER_IMAGE,
    sortOrder,
    createdOn: "2024-01-01T00:00:00Z",
  };
}

// A photo-only item (no box, no place, no metadata) used by the gallery tests, so the
// screenshot is dominated by the gallery itself.
const mockPhotoItem = {
  id: 107,
  name: "Garden gnome",
  description: null,
  boxId: null,
  storageUnitId: null,
  fields: [],
  createdOn: "2024-01-01T00:00:00Z",
  modifiedOn: null,
};

const mockThreePhotos = [
  mockPhotoAttachment(1, "front", 0),
  mockPhotoAttachment(2, "back", 1),
  mockPhotoAttachment(3, "underside", 2),
];

const mockRecipeDetail = {
  id: 1, name: "Pasta Carbonara", notes: "Classic Italian.",
  cookTimeMinutes: 30, servings: 4, servingsType: "People",
  createdOn: "2024-01-01T00:00:00Z", modifiedOn: null,
};

const mockRecipeShares = [
  { id: 1, token: "tok1", shareUrl: "/shared/recipe/tok1",
    targetEmail: null, expiresAt: "2025-02-15T00:00:00Z",
    createdOn: "2025-01-15T00:00:00Z", isExpired: false, isClaimed: false },
  { id: 2, token: "tok2", shareUrl: "/shared/recipe/tok2",
    targetEmail: "friend@example.com", expiresAt: null,
    createdOn: "2025-01-15T00:00:00Z", isExpired: false, isClaimed: false },
];

const mockSharedRecipe = {
  recipeId: 1, recipeName: "Pasta Carbonara",
  notes: "Classic Italian.", cookTimeMinutes: 30, servings: 4,
  servingsType: "People",
  ingredients: [
    { name: "Spaghetti", amount: 200, unit: "g", group: null, sortOrder: 0 },
    { name: "Eggs", amount: 3, unit: null, group: null, sortOrder: 1 },
  ],
  steps: [
    { description: "Boil pasta until al dente.", sortOrder: 0 },
    { description: "Mix eggs with cheese and toss with hot pasta.", sortOrder: 1 },
  ],
  tags: ["italian", "pasta"],
  imageUrls: [],
  isExpired: false, isTargeted: false, targetEmail: null,
};

const mockHouseholdDetail = {
  id: 1,
  name: "Smith Family",
  createdOn: "2024-01-01T00:00:00Z",
  members: [
    { userId: 1, name: "Admin", email: "admin@anything.local", role: "Owner", joinedOn: "2024-01-01T00:00:00Z" },
    { userId: 2, name: "Jane Smith", email: "jane@example.com", role: "Member", joinedOn: "2024-01-15T00:00:00Z" },
  ],
};

const mockPendingInvites = [
  {
    id: 1,
    token: "test-invite-token",
    email: "admin@anything.local",
    householdId: 2,
    householdName: "Work Team",
    expiresAt: "2025-01-22T10:00:00Z",
    inviteUrl: "/register?token=test-invite-token",
  },
];

// Notifications. The default unread count is 0 so the burger button renders
// without a badge on every other page's snapshot — the badge gets its own tests
// below rather than altering ~130 unrelated baselines.
const mockNotifications = [
  {
    id: 1,
    category: "announcement",
    title: "Bin day moved to Thursday",
    body: "The council changed the collection day for this week only.",
    linkUrl: null,
    createdOn: "2025-01-15T08:30:00Z",
    readOn: null,
  },
  {
    id: 2,
    category: "householdmember",
    title: "Sam joined the household",
    body: null,
    linkUrl: "/households/1",
    createdOn: "2025-01-14T16:00:00Z",
    readOn: null,
  },
  {
    id: 3,
    category: "announcement",
    title: "Summerhouse keys are in the drawer",
    body: null,
    linkUrl: null,
    createdOn: "2025-01-12T11:00:00Z",
    readOn: "2025-01-12T12:00:00Z",
  },
];

// One row per send, not per recipient — the endpoint groups the fan-out.
const mockSentNotifications = [
  {
    category: "announcement",
    title: "Bin day moved to Thursday",
    body: "The council changed the collection day for this week only.",
    sentOn: "2025-01-15T08:30:00Z",
    recipients: 4,
    readCount: 2,
  },
  {
    category: "announcement",
    title: "Summerhouse keys are in the drawer",
    body: null,
    sentOn: "2025-01-12T11:00:00Z",
    recipients: 1,
    readCount: 1,
  },
];

// A syntactically valid (not real) VAPID public key: 65 base64url-encoded
// bytes, which is what vapidKeyToBytes decodes and PushManager expects.
const MOCK_VAPID_PUBLIC_KEY =
  "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";

const mockNotificationPreferences = [
  { category: "announcement", inAppEnabled: true },
  { category: "householdmember", inAppEnabled: false },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Intercept all backend API calls and return deterministic mock responses.
 * Routes are registered from most-general to most-specific; because Playwright
 * uses LIFO ordering, the last-registered (most-specific) route wins.
 */
async function setupApiMocks(page: Page) {
  // NOTE: Playwright evaluates registered routes in LIFO order, so more-specific
  // patterns must be registered AFTER the general catch-all for the same prefix.
  //
  // The backend uses kebab-case URL paths (e.g. /api/shopping-lists) which is
  // what the Kiota-generated client sends; camelCase aliases do not exist.

  // ---- Lists (checklists) ----
  await page.route("**/api/checklists**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockShoppingLists });
    } else {
      route.continue();
    }
  });
  await page.route(/\/api\/checklists\/\d+\/items/, (route) =>
    route.fulfill({ json: mockShoppingListItems })
  );
  // Blank query = the list's usuals; otherwise substring or one-typo matches,
  // like the backend's ranked search.
  await page.route(/\/api\/checklists\/\d+\/item-suggestions/, (route) => {
    const query = (new URL(route.request().url()).searchParams.get("query") ?? "").toLowerCase();
    const matches = mockItemSuggestions.filter((s) => {
      const name = s.name.toLowerCase();
      return !query || name.includes(query) || editDistanceForMock(query, name) <= 1;
    });
    route.fulfill({ json: matches });
  });
  await page.route(/\/api\/checklists\/1$/, (route) =>
    route.fulfill({ json: { id: 1, name: "Weekly Groceries", type: 1, deletedOn: null } })
  );
  await page.route(/\/api\/checklists\/3$/, (route) =>
    route.fulfill({ json: mockGeneralList })
  );
  // List templates (registered after the general checklists route → higher LIFO priority)
  await page.route("**/api/checklists/templates**", (route) =>
    route.fulfill({ json: mockListTemplates })
  );
  await page.route(/\/api\/checklists\/4$/, (route) =>
    route.fulfill({ json: mockListFromTemplate })
  );
  await page.route(/\/api\/checklists\/4\/items/, (route) =>
    route.fulfill({ json: mockGeneralChecklistItems })
  );

  // ---- Bills ----
  await page.route("**/api/bills**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockBills });
    } else {
      route.continue();
    }
  });
  await page.route("**/api/bills/summary**", (route) =>
    route.fulfill({ json: mockBillSummary })
  );
  await page.route(/\/api\/bills\/\d+$/, (route) =>
    route.fulfill({ json: mockBills[0] })
  );
  await page.route(/\/api\/bills\/\d+\//, (route) =>
    route.fulfill({ json: [] })
  );

  // ---- Recipes ----
  await page.route("**/api/recipes**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockRecipes });
    } else {
      route.continue();
    }
  });
  await page.route("**/api/recipes/tags**", (route) =>
    route.fulfill({ json: [] })
  );
  await page.route(/\/api\/recipes\/\d+\//, (route) =>
    route.fulfill({ json: [] })
  );
  // More-specific: single recipe detail (LIFO: higher priority than catch-all above)
  await page.route(/\/api\/recipes\/\d+$/, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockRecipeDetail });
    } else {
      route.continue();
    }
  });
  // Recipe shares sub-route (LIFO: overrides the generic /\d+\/ → [] above)
  await page.route(/\/api\/recipes\/\d+\/shares/, (route) =>
    route.fulfill({ json: [] })
  );
  // ---- Shared recipe (public endpoint) ----
  await page.route("**/api/shared/recipes/**", (route) =>
    route.fulfill({ json: mockSharedRecipe })
  );

  // ---- Food plan (/api/food-plan/*) ----
  await page.route("**/api/food-plan/**", (route) =>
    route.fulfill({ json: null })
  );
  // More-specific overrides registered after → higher LIFO priority
  await page.route("**/api/food-plan/settings**", (route) =>
    route.fulfill({ json: mockFoodPlanSettings })
  );
  await page.route("**/api/food-plan/entries**", (route) =>
    route.fulfill({ json: mockFoodPlanEntries })
  );
  await page.route("**/api/food-plan/notes**", (route) =>
    route.fulfill({ json: mockFoodPlanNotes })
  );
  await page.route("**/api/food-plan/suggestions**", (route) =>
    route.fulfill({ json: mockFoodPlanSuggestions })
  );
  await page.route("**/api/food-plan/seasonal-tags**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockSeasonalTagRules });
    } else {
      route.fulfill({ status: 204, body: "" });
    }
  });

  // ---- Home page card preferences ----
  await page.route("**/api/home/card-preferences**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockHomeCardPreferences });
    } else {
      route.fulfill({ status: 204, body: "" });
    }
  });

  // ---- Misc ----
  await page.route("**/api/shopping-list-recommendations/export**", (route) =>
    route.fulfill({ json: { recommendations: [] } })
  );
  await page.route("**/api/shopping-list-recommendations**", (route) =>
    route.fulfill({ json: mockRecommendations })
  );
  // Registered after the list route so it takes precedence for /search. Simulates
  // the backend's ranked, typo-tolerant search: a substring match or an anagram
  // (adjacent-transposition typo, e.g. "mlik" -> "Milk") surfaces the item. Hidden
  // (recipe-seeded) recommendations are excluded, mirroring the real endpoint.
  await page.route("**/api/shopping-list-recommendations/search**", (route) => {
    const query = (new URL(route.request().url()).searchParams.get("query") ?? "").toLowerCase();
    const matches = mockRecommendations.filter((r) => {
      if (r.includeInSuggestions === false) return false;
      const name = (r.name ?? "").toLowerCase();
      return name.includes(query) || editDistanceForMock(query, name) <= 1;
    });
    route.fulfill({ json: matches });
  });
  // Management list: mirrors the backend's list-scope + visibility filters so the
  // filter bar shows realistic results (a list sees its own + shared suggestions).
  await page.route("**/api/shopping-list-recommendations/all**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const listId = params.get("shoppingListId");
    const sharedOnly = params.get("sharedOnly") === "true";
    const uncategorized = params.get("uncategorized") === "true";
    const includeInSuggestions = params.get("includeInSuggestions");
    let items = mockRecommendations;
    if (sharedOnly) {
      items = items.filter((r) => r.shoppingListId == null);
    } else if (listId != null) {
      items = items.filter((r) => r.shoppingListId === Number(listId) || r.shoppingListId == null);
    }
    if (uncategorized) items = items.filter((r) => r.categoryId == null);
    if (includeInSuggestions === "true") items = items.filter((r) => r.includeInSuggestions);
    else if (includeInSuggestions === "false") items = items.filter((r) => !r.includeInSuggestions);
    route.fulfill({ json: items });
  });
  // Duplicate-review groups for the "Find duplicates" merge dialog. Registered
  // after the catch-all so it wins for /duplicates. Two typo groups over names
  // NOT already in mockRecommendations, so the dialog stands on its own.
  await page.route("**/api/shopping-list-recommendations/duplicates**", (route) =>
    route.fulfill({ json: [
      { members: [
        { id: 201, name: "Tomato", categoryId: null, includeInSuggestions: true, shoppingListId: null },
        { id: 202, name: "Tomatoe", categoryId: null, includeInSuggestions: true, shoppingListId: null },
      ] },
      { members: [
        { id: 203, name: "Yoghurt", categoryId: null, includeInSuggestions: true, shoppingListId: null },
        { id: 204, name: "Yogurt", categoryId: null, includeInSuggestions: true, shoppingListId: null },
      ] },
    ] })
  );
  await page.route("**/api/suggestion-categories/export**", (route) =>
    route.fulfill({ json: { categories: [] } })
  );
  await page.route("**/api/suggestion-categories**", (route) =>
    route.fulfill({ json: [] })
  );
  await page.route("**/api/units**", (route) =>
    route.fulfill({ json: mockUnits })
  );
  await page.route("**/api/units/export**", (route) =>
    route.fulfill({ json: { units: [] } })
  );
  await page.route("**/api/auth/invites**", (route) =>
    route.fulfill({ json: [] })
  );
  // More-specific override for /me (LIFO: registered after → higher priority)
  await page.route("**/api/auth/invites/me", (route) =>
    route.fulfill({ json: [] })
  );

  // ---- Global search ----
  // Registered general-to-specific (LIFO): the base /api/search route handles
  // the search box's GET, then the more specific /overview and /rebuild-index
  // routes (registered after) take precedence for those exact operations.
  await page.route("**/api/search**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockSearchResults });
    } else {
      route.continue();
    }
  });
  await page.route("**/api/search/overview**", (route) =>
    route.fulfill({ json: mockSearchIndexOverview })
  );
  await page.route("**/api/search/rebuild-index**", (route) =>
    route.fulfill({ json: { indexed: 42 } })
  );

  // ---- MCP access tokens ----
  await page.route("**/api/personal-access-tokens**", (route) => {
    if (route.request().method() === "POST") {
      route.fulfill({ status: 201, json: mockCreatedPersonalAccessToken });
    } else if (route.request().method() === "GET") {
      route.fulfill({ json: mockPersonalAccessTokens });
    } else {
      route.fulfill({ status: 204 });
    }
  });

  // ---- Notes ----
  // General-to-specific (LIFO): the list route first, then the by-id route
  // registered after it so a detail GET wins.
  await page.route("**/api/notes**", (route) => {
    const method = route.request().method();
    if (method === "GET") {
      route.fulfill({ json: mockNotes });
    } else if (method === "POST") {
      // Autosave creates the note as soon as its first line is finished, and
      // needs the assigned id back to switch from creating to updating.
      route.fulfill({ status: 201, json: mockNoteDetail });
    } else {
      route.fulfill({ status: 204, body: "" });
    }
  });
  await page.route(/\/api\/notes\/\d+$/, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockNoteDetail });
    } else {
      route.fulfill({ status: 204, body: "" });
    }
  });

  // ---- Storage (inventory) ----
  // General-to-specific (LIFO): each list route first, then its by-id route
  // registered after it so a detail GET wins.
  await page.route("**/api/inventory-storage-units**", (route) =>
    route.fulfill({ json: mockStoragePlaces })
  );
  await page.route(/\/api\/inventory-storage-units\/(\d+)$/, (route) => {
    const id = Number(/(\d+)$/.exec(route.request().url())?.[1]);
    const place = mockStoragePlaces.find((p) => p.id === id);
    route.fulfill(place ? { json: place } : { status: 404, body: "" });
  });
  await page.route("**/api/inventory-boxes**", (route) =>
    route.fulfill({ json: mockStorageBoxes })
  );
  await page.route(/\/api\/inventory-boxes\/(\d+)$/, (route) => {
    const id = Number(/(\d+)$/.exec(route.request().url())?.[1]);
    const box = mockStorageBoxes.find((b) => b.id === id);
    route.fulfill(box ? { json: box } : { status: 404, body: "" });
  });
  await page.route("**/api/inventory-items**", (route) =>
    route.fulfill({ json: mockStorageItems })
  );
  await page.route(/\/api\/inventory-items\/(\d+)$/, (route) => {
    const id = Number(/(\d+)$/.exec(route.request().url())?.[1]);
    const item = mockStorageItems.find((i) => i.id === id);
    route.fulfill(item ? { json: item } : { status: 404, body: "" });
  });
  // Attachments default to empty; individual tests override for a specific
  // owner id when they need a photo or document to render.
  await page.route(/\/api\/inventory-items\/(\d+)\/attachments$/, (route) =>
    route.fulfill({ json: [] })
  );
  await page.route(/\/api\/inventory-boxes\/(\d+)\/attachments$/, (route) =>
    route.fulfill({ json: [] })
  );
  await page.route(/\/api\/inventory-storage-units\/(\d+)\/attachments$/, (route) =>
    route.fulfill({ json: [] })
  );

  // ---- Households ----
  await page.route("**/api/households**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockHouseholds });
    } else {
      route.continue();
    }
  });
  // More-specific: individual household detail (LIFO: registered after → higher priority)
  await page.route(/\/api\/households\/\d+$/, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockHouseholdDetail });
    } else {
      route.continue();
    }
  });
  await page.route(/\/api\/households\/\d+\/members/, (route) =>
    route.fulfill({ status: 204, body: "" })
  );

  // ---- Renovation home card ----
  // Empty by default, so the card shows its "No renovation projects yet" state.
  // Renovation tests override this with a project (registered later, so it wins).
  await page.route(/\/api\/renovation-projects\/?(\?.*)?$/, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: [] });
    } else {
      route.continue();
    }
  });

  // ---- Notifications ----
  // AppLayout reads the unread count on every authenticated page (it badges the
  // burger button), so this route has to exist for every snapshot — without it
  // the request goes unmocked and networkidle never settles.
  await page.route("**/api/notifications**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockNotifications });
    } else {
      route.fulfill({ status: 204, body: "" });
    }
  });
  // More-specific (LIFO: registered after → higher priority)
  await page.route("**/api/notifications/unread-count**", (route) =>
    route.fulfill({ json: { count: 0 } })
  );
  await page.route("**/api/notifications/sent**", (route) =>
    route.fulfill({ json: mockSentNotifications })
  );
  await page.route("**/api/notifications/preferences**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: mockNotificationPreferences });
    } else {
      route.fulfill({ status: 204, body: "" });
    }
  });
  // Push. The settings page reads this on every visit, and a real Chromium
  // *does* support Web Push — so without a route here the request goes
  // unmocked and networkidle never resolves.
  await page.route("**/api/notifications/push/config**", (route) =>
    route.fulfill({ json: { enabled: true, publicKey: MOCK_VAPID_PUBLIC_KEY } })
  );
  await page.route("**/api/notifications/push/devices**", (route) =>
    route.fulfill({ status: 204, body: "" })
  );

  // Block SSE / EventSource connections — no backend is running in visual tests,
  // and an open or retrying EventSource would prevent networkidle from resolving.
  await page.route("**/api/events**", (route) => route.abort());
}

/**
 * Pins the browser's push capability: a service worker whose PushManager
 * returns `subscription` (null for "supported but not subscribed"), and a
 * Notification permission.
 *
 * Both halves are required, and for different reasons — this cost two CI
 * round trips:
 *  - CI runs the headless shell, which has **no `navigator.serviceWorker`**,
 *    so an unstubbed page reports push unsupported while full Chromium
 *    (what a web session verifies against locally) reports it supported.
 *  - Headless Chrome defaults `Notification.permission` to **"denied"**, so
 *    even with a worker the page renders the blocked copy rather than an
 *    actionable "Turn on".
 * Neither shows up locally, and an already-subscribed page hides both
 * (usePushSubscription resolves "on" before "denied").
 */
async function stubPushSupport(
  page: Page,
  subscription: { endpoint: string } | null,
  permission: "default" | "granted" | "denied" = "default"
) {
  await page.addInitScript(
    ({ endpoint, permission: notificationPermission }) => {
      const pushSubscription = endpoint
        ? { endpoint, getKey: () => null, unsubscribe: async () => true }
        : null;
      const registration = {
        pushManager: {
          getSubscription: async () => pushSubscription,
          subscribe: async () => pushSubscription,
        },
      };
      Object.defineProperty(navigator, "serviceWorker", {
        configurable: true,
        value: {
          register: async () => registration,
          getRegistration: async () => registration,
          ready: Promise.resolve(registration),
          addEventListener: () => {},
        },
      });
      Object.defineProperty(window, "Notification", {
        configurable: true,
        value: {
          permission: notificationPermission,
          requestPermission: async () => notificationPermission,
        },
      });
    },
    { endpoint: subscription?.endpoint ?? null, permission }
  );
}

/** Common options for toHaveScreenshot. */
const screenshotOptions = {
  fullPage: true,
  animations: "disabled" as const,
};

// The food-plan list loads ±8 weeks and grows by infinite scroll, so a
// full-page capture would be thousands of pixels tall — and Chromium's
// full-page capture enlarges the viewport, which puts both scroll sentinels in
// range and loads more weeks mid-capture. Capture the viewport instead; the
// page scrolls today into view on load, so that is the part worth seeing.
const foodPlanScreenshotOptions = {
  ...screenshotOptions,
  fullPage: false,
};

// ---------------------------------------------------------------------------
// Login page (unauthenticated)
// ---------------------------------------------------------------------------

test.describe("Visual Snapshots - Login Page", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("login page", async ({ page }) => {
    await page.clock.setFixedTime(FIXED_DATE);
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("login.png", screenshotOptions);
  });

  // Validation and auth errors render inline under the form (role="alert"),
  // not as a toast — this captures that new inline-error visual state.
  test("login page - inline error", async ({ page }) => {
    await page.clock.setFixedTime(FIXED_DATE);
    await page.route("**/api/auth/login", (route) =>
      route.fulfill({ status: 401, json: { message: "Unauthorized" } })
    );
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    await page.getByPlaceholder("Enter your email").fill("wrong@example.com");
    await page.getByPlaceholder("Enter your password").fill("wrongpassword");
    await page.getByRole("button", { name: "Sign In" }).click();
    // Scope to the form's error text: getByRole("alert") also matches Next.js's
    // built-in __next-route-announcer__ div, tripping strict-mode.
    await expect(page.getByText("Invalid email or password")).toBeVisible();
    await expect(page).toHaveScreenshot("login-inline-error.png", screenshotOptions);
  });
});

// ---------------------------------------------------------------------------
// Authenticated pages
// ---------------------------------------------------------------------------

test.describe("Visual Snapshots - Authenticated Pages", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_DATE);
    await setupApiMocks(page);
  });

  // ---- Home ----

  test("home page - with data", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("No renovation projects yet")).toBeVisible();
    await expect(page).toHaveScreenshot("home-with-data.png", screenshotOptions);
  });

  test("home page - header menu", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // Settings moved from a header icon into the ⋮ menu; the home page has no
    // floating action of its own.
    await page.getByRole("button", { name: "More options" }).click();
    await expect(page.getByRole("menuitem", { name: "Customize home page" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Page actions" })).toHaveCount(0);
    await expect(page).toHaveScreenshot("home-header-menu.png", screenshotOptions);
  });

  test("home page - edit mode", async ({ page }) => {
    // Lists moved first and Bills hidden, so the snapshot shows the dashed
    // borders, drag handles, switches and a dimmed hidden card.
    await page.route("**/api/home/card-preferences**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: [
            { cardKey: "lists", sortOrder: 0, isVisible: true },
            { cardKey: "foodplan", sortOrder: 1, isVisible: true },
            { cardKey: "bills", sortOrder: 2, isVisible: false },
            { cardKey: "notes", sortOrder: 3, isVisible: true },
          ],
        });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });

    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Customize home page" }).click();
    await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Show Bills on home page" })).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Drag to reorder Lists" })).toBeVisible();
    await expect(page).toHaveScreenshot("home-edit-mode.png", screenshotOptions);
  });

  test("app drawer - open on a short viewport", async ({ page }) => {
    // A short viewport is the case that matters: the nav must scroll so the
    // account/logout footer stays in view instead of being pushed off-screen.
    await page.setViewportSize({ width: 390, height: 560 });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /^Open menu/ }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.locator('img[src*="logo"]')).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Log out" })).toBeInViewport();
    await expect(page).toHaveScreenshot("app-drawer-short-viewport.png", {
      animations: "disabled" as const,
    });
  });

  test("home page - quick create card", async ({ page }) => {
    // Show the Quick Create card (List / Recipe / Bill / Meal shortcuts) on top.
    await page.route("**/api/home/card-preferences**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: [
            { cardKey: "quickcreate", sortOrder: 0, isVisible: true },
            { cardKey: "foodplan", sortOrder: 1, isVisible: true },
            { cardKey: "lists", sortOrder: 2, isVisible: true },
            { cardKey: "bills", sortOrder: 3, isVisible: true },
          ],
        });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("home-quick-create-card.png", screenshotOptions);
  });

  test("home page - empty state", async ({ page }) => {
    // Override to return empty collections
    await page.route("**/api/food-plan/entries**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.route("**/api/food-plan/notes**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.route("**/api/checklists**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [] });
      } else {
        route.continue();
      }
    });
    await page.route("**/api/recipes**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [] });
      } else {
        route.continue();
      }
    });
    await page.route("**/api/bills/summary**", (route) =>
      route.fulfill({ json: emptyBillSummary })
    );

    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("No renovation projects yet")).toBeVisible();
    await expect(page.getByText(/No meals planned for/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Add", exact: true })).toBeVisible();
    await expect(page).toHaveScreenshot("home-empty.png", screenshotOptions);
  });

  test("home page - load error state", async ({ page }) => {
    // The regression this guards: a failed load leaves React Query with no
    // data, which used to render exactly like an empty household ("No notes
    // yet", "No meals planned", Bills card gone). Every card must say the
    // load failed instead.
    await page.route("**/api/home/card-preferences**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: [
            { cardKey: "foodplan", sortOrder: 0, isVisible: true },
            { cardKey: "notes", sortOrder: 1, isVisible: true },
            { cardKey: "lists", sortOrder: 2, isVisible: true },
            { cardKey: "bills", sortOrder: 3, isVisible: true },
          ],
        });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });
    const fail = (route: Route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ status: 500, json: { error: "Internal Server Error" } });
      } else {
        route.continue();
      }
    };
    await page.route("**/api/food-plan/entries**", fail);
    await page.route("**/api/notes**", fail);
    await page.route("**/api/checklists**", fail);
    await page.route("**/api/bills/summary**", fail);

    await page.goto("/");
    // Each card retries before giving up, so wait on the messages themselves
    // rather than networkidle, which resolves during the retry backoff.
    await expect(page.getByText("Couldn't load today's menu")).toBeVisible();
    await expect(page.getByText("Couldn't load notes")).toBeVisible();
    await expect(page.getByText("Couldn't load lists")).toBeVisible();
    await expect(page.getByText("Couldn't load bills")).toBeVisible();
    await expect(page.getByText("No notes yet. Jot down anything you want to keep.")).toHaveCount(0);
    await expect(page).toHaveScreenshot("home-load-error.png", screenshotOptions);
  });

  test("home page - note without meals", async ({ page }) => {
    // No meals planned for today, but a note exists for the day
    await page.route("**/api/food-plan/entries**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.route("**/api/food-plan/notes**", (route) =>
      route.fulfill({ json: [{ id: 2, date: "2025-01-15", note: "Eating out tonight" }] })
    );

    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("No renovation projects yet")).toBeVisible();
    // The note is the day's plan: one clickable row, no empty-state message.
    await expect(page.getByRole("button", { name: "Eating out tonight" })).toBeVisible();
    await expect(page.getByText(/No meals planned/)).toHaveCount(0);
    await expect(page).toHaveScreenshot("home-note-without-meals.png", screenshotOptions);
  });

  test("home page - loading skeleton", async ({ page }) => {
    // Hold card preferences pending so we capture the skeleton shown before
    // the customisation is known, instead of the default card set.
    await page.route("**/api/home/card-preferences**", () => {
      // intentionally hang to show loading state
    });
    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");
    await expect(page).toHaveScreenshot("home-loading-skeleton.png", screenshotOptions);
  });

  test("home page - search card", async ({ page }) => {
    // Show the Search card on top, idle (no query typed yet).
    await page.route("**/api/home/card-preferences**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: [
            { cardKey: "search", sortOrder: 0, isVisible: true },
            { cardKey: "foodplan", sortOrder: 1, isVisible: true },
            { cardKey: "lists", sortOrder: 2, isVisible: true },
            { cardKey: "bills", sortOrder: 3, isVisible: true },
          ],
        });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("home-search-card.png", screenshotOptions);
  });

  test("home page - search card with results", async ({ page }) => {
    await page.route("**/api/home/card-preferences**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: [
            { cardKey: "search", sortOrder: 0, isVisible: true },
            { cardKey: "foodplan", sortOrder: 1, isVisible: true },
            { cardKey: "lists", sortOrder: 2, isVisible: true },
            { cardKey: "bills", sortOrder: 3, isVisible: true },
          ],
        });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // One navigable (Recipe) and one non-navigable (InventoryItem) result, so
    // the snapshot shows both the linked and disabled row styles. Asserting on
    // the snippet text (not the title) avoids colliding with "Pasta Carbonara"
    // in the Today's Menu food-plan card, which would otherwise satisfy the
    // wait immediately — before the search debounce/fetch actually resolves.
    await page.getByLabel("Search everything").fill("pasta");
    await expect(page.getByText("Classic Italian.")).toBeVisible();
    await expect(page).toHaveScreenshot("home-search-card-with-results.png", screenshotOptions);
  });

  test("home page - search card with recent searches", async ({ page }) => {
    await page.route("**/api/home/card-preferences**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: [
            { cardKey: "search", sortOrder: 0, isVisible: true },
            { cardKey: "foodplan", sortOrder: 1, isVisible: true },
            { cardKey: "lists", sortOrder: 2, isVisible: true },
            { cardKey: "bills", sortOrder: 3, isVisible: true },
          ],
        });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });
    // Recent searches are device-local (localStorage), newest first.
    await page.addInitScript(() => {
      localStorage.setItem("recentSearches", JSON.stringify(["christmas lights", "pasta", "drill"]));
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // The list only appears once the search field is entered.
    await expect(page.getByRole("list", { name: "Recent searches" })).toBeHidden();
    await page.getByLabel("Search everything").click();
    await expect(page.getByRole("list", { name: "Recent searches" })).toBeVisible();
    await expect(page).toHaveScreenshot("home-search-card-recent.png", screenshotOptions);
  });

  test("home page - search card error state", async ({ page }) => {
    await page.route("**/api/home/card-preferences**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: [
            { cardKey: "search", sortOrder: 0, isVisible: true },
            { cardKey: "foodplan", sortOrder: 1, isVisible: true },
            { cardKey: "lists", sortOrder: 2, isVisible: true },
            { cardKey: "bills", sortOrder: 3, isVisible: true },
          ],
        });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });
    // Override the search route (registered after the general one, so it wins)
    // to simulate a backend failure, distinct from the "no results" empty state.
    await page.route("**/api/search**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ status: 500, json: { error: "Internal Server Error" } });
      } else {
        route.continue();
      }
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Search everything").fill("pasta");
    await expect(page.getByText("Couldn't load search results")).toBeVisible();
    await expect(page).toHaveScreenshot("home-search-card-error.png", screenshotOptions);
  });

  // ---- Notes ----

  test("notes - list with items", async ({ page }) => {
    await page.goto("/notes");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Wifi password")).toBeVisible();
    await expect(page).toHaveScreenshot("notes-list.png", screenshotOptions);
  });

  test("notes - empty state", async ({ page }) => {
    await page.route("**/api/notes**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [] });
      } else {
        route.continue();
      }
    });
    await page.goto("/notes");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(/No notes yet/)).toBeVisible();
    await expect(page).toHaveScreenshot("notes-empty.png", screenshotOptions);
  });

  test("notes - load error state", async ({ page }) => {
    // Covers the shared LoadErrorState at page scale (with its retry button);
    // the home-page test covers the same component in a card.
    await page.route("**/api/notes**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ status: 500, json: { error: "Internal Server Error" } });
      } else {
        route.continue();
      }
    });
    await page.goto("/notes");
    await expect(page.getByText("Couldn't load notes")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page.getByText(/No notes yet/)).toHaveCount(0);
    await expect(page).toHaveScreenshot("notes-load-error.png", screenshotOptions);
  });

  test("note detail - always-on editor with the title in the header", async ({ page }) => {
    await page.goto("/notes/1");
    await page.waitForLoadState("networkidle");
    // Assert on the rendered document rather than trusting the screenshot: a
    // baseline generated before this feature would otherwise pass silently.
    await expect(page.getByRole("heading", { name: "Guest network" })).toBeVisible();
    await expect(page.getByText("Reboot it if the lights go red")).toBeVisible();
    // The title lives in the top bar only — there is no title field on the page.
    await expect(page.getByRole("heading", { name: "Wifi password", level: 1 })).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
    // Named explicitly because a toolbar button is a small fraction of a
    // mostly-blank full-page screenshot — under the snapshot comparison's
    // diff-ratio threshold, so a baseline predating it would still "match".
    await expect(page.getByRole("button", { name: "Insert table" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Insert list" })).toBeVisible();
    await expect(page.getByRole("button", { name: "More options" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    await expect(page).toHaveScreenshot("note-detail.png", screenshotOptions);
  });

  test("note detail - empty body", async ({ page }) => {
    await routeNoteDetail(page, mockEmptyNoteDetail);
    await page.goto("/notes/2");
    await page.waitForLoadState("networkidle");
    // The placeholder is CSS-generated, so assert on the editing surface itself.
    await expect(page.getByRole("textbox", { name: "Note content" })).toBeVisible();
    await expect(page).toHaveScreenshot("note-detail-empty.png", screenshotOptions);
  });

  test("note detail - with an embedded image", async ({ page }) => {
    await routeNoteDetail(page, mockNoteDetailWithImage);
    await page.goto("/notes/3");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("img")).toBeVisible();
    await expect(page).toHaveScreenshot("note-detail-with-image.png", screenshotOptions);
  });

  test("note detail - with tables", async ({ page }) => {
    await routeNoteDetail(page, mockNoteDetailWithTable);
    await page.goto("/notes/4");
    await page.waitForLoadState("networkidle");
    // Assert the table actually rendered before screenshotting: a baseline
    // generated before the table nodes existed would otherwise pass silently.
    await expect(page.getByRole("columnheader", { name: "Item" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Tent" })).toBeVisible();
    await expect(page).toHaveScreenshot("note-detail-with-table.png", screenshotOptions);
  });

  test("note detail - table controls with the caret in a cell", async ({ page }) => {
    await routeNoteDetail(page, mockNoteDetailWithTable);
    await page.goto("/notes/4");
    await page.waitForLoadState("networkidle");
    await page.getByRole("cell", { name: "Tent" }).click();
    // Clicking a cell only moves the selection, which changes no React state —
    // this row appearing is what proves the toolbar subscribes to the editor
    // rather than reading it during render.
    await expect(page.getByRole("toolbar", { name: "Table" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add row" })).toBeVisible();
    await expect(page).toHaveScreenshot("note-detail-table-toolbar.png", screenshotOptions);
  });

  test("note detail - table in the read-only offline view", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "onLine", { get: () => false, configurable: true });
    });
    await routeNoteDetail(page, mockNoteDetailWithTable);
    await page.goto("/notes/4");
    await page.waitForLoadState("networkidle");
    // The read-only renderer shares NOTE_PROSE_CLASSES with the editor, so this
    // is what proves a table looks the same in both surfaces.
    await expect(page.getByRole("columnheader", { name: "Item" })).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Formatting" })).toHaveCount(0);
    await expect(page).toHaveScreenshot("note-detail-table-readonly.png", screenshotOptions);
  });

  test("note detail - with an embedded list", async ({ page }) => {
    await routeNoteDetail(page, mockNoteDetailWithList);
    await page.goto("/notes/5");
    await page.waitForLoadState("networkidle");
    // Assert the node view actually mounted and fetched the real list before
    // screenshotting — a baseline taken before the node existed would otherwise
    // keep passing against a note that silently renders nothing.
    await expect(page.getByText("Weekly Groceries")).toBeVisible();
    await expect(page.getByText("Milk")).toBeVisible();
    await expect(page.getByText("2 loaves")).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove list from note" })).toBeVisible();
    // The header doubles as the way to the list's own page (#808).
    await expect(page.getByRole("link", { name: "Weekly Groceries" })).toHaveAttribute("href", "/lists/1");
    await expect(page).toHaveScreenshot("note-detail-with-list.png", screenshotOptions);
  });

  // ---- Notes: printing ----
  //
  // `emulateMedia({ media: "print" })` renders the page under the print
  // stylesheet, so these screenshots are what actually comes out of the
  // printer — app chrome gone, light palette, block flow.

  test("note detail - print menu", async ({ page }) => {
    await page.goto("/notes/1");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "More options" }).click();
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Print" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Delete" })).toBeVisible();
    await expect(page).toHaveScreenshot("note-print-menu.png", screenshotOptions);
  });

  test("note detail - print layout", async ({ page }) => {
    await page.emulateMedia({ media: "print" });
    await page.goto("/notes/1");
    await page.waitForLoadState("networkidle");
    // The body survives; every piece of app chrome around it does not.
    await expect(page.getByRole("heading", { name: "Guest network" })).toBeVisible();
    await expect(page.getByText("Reboot it if the lights go red")).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Formatting" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "More options" })).toHaveCount(0);
    await expect(page).toHaveScreenshot("note-detail-print.png", screenshotOptions);
  });

  test("note detail - print layout is light even in dark mode", async ({ page }) => {
    await page.emulateMedia({ media: "print", colorScheme: "dark" });
    await page.goto("/notes/1");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Guest network" })).toBeVisible();

    // The real regression assertion, and the reason it is not a PNG diff: a
    // mostly-white page turning dark still lands under maxDiffPixelRatio often
    // enough to pass. Both channels carrying dark styling are scoped to
    // `screen` in globals.css precisely so `prefers-color-scheme: dark` cannot
    // reach paper — so the printed colours must not depend on the scheme at
    // all. Comparing the two rather than pinning literals keeps this off the
    // browser's colour serialisation (`text-gray-900` reports as `lab(...)`).
    const printedColours = () =>
      page.locator(".note-prose").first().evaluate((el) => ({
        text: getComputedStyle(el).color,
        page: getComputedStyle(document.body).backgroundColor,
      }));

    const inDark = await printedColours();
    await page.emulateMedia({ media: "print", colorScheme: "light" });
    expect(inDark).toEqual(await printedColours());
    expect(inDark.page).toBe("rgb(255, 255, 255)");

    await page.emulateMedia({ media: "print", colorScheme: "dark" });
    await expect(page).toHaveScreenshot("note-detail-print-dark.png", screenshotOptions);
  });

  test("note detail - print layout with an embedded list", async ({ page }) => {
    await page.emulateMedia({ media: "print" });
    await routeNoteDetail(page, mockNoteDetailWithList);
    await page.goto("/notes/5");
    await page.waitForLoadState("networkidle");
    // The embed's rows are content and print; its ✕ is editor chrome and does not.
    await expect(page.getByText("Weekly Groceries")).toBeVisible();
    await expect(page.getByText("Milk")).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove list from note" })).toHaveCount(0);
    await expect(page).toHaveScreenshot("note-detail-list-print.png", screenshotOptions);
  });

  test("note - insert list dialog", async ({ page }) => {
    await page.goto("/notes/1");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Insert list" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("button", { name: /Weekly Groceries/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Hardware Store/ })).toBeVisible();
    await expect(page).toHaveScreenshot("note-insert-list-dialog.png", screenshotOptions);
  });

  test("note detail - embedded list in the read-only offline view", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "onLine", { get: () => false, configurable: true });
    });
    await routeNoteDetail(page, mockNoteDetailWithList);
    await page.goto("/notes/5");
    await page.waitForLoadState("networkidle");
    // The read-only renderer builds from the same extension list as the editor,
    // so this is what proves the node view mounts there too — with its rows
    // inert, since only an editable note offers to tick items off. (The API is
    // mocked, so the items still load; the genuinely offline "nothing cached"
    // fallback is covered by EmbeddedList.test.tsx.)
    await expect(page.getByText("Weekly Groceries")).toBeVisible();
    await expect(page.getByRole("button", { name: "Check item" }).first()).toBeDisabled();
    await expect(page.getByRole("button", { name: "Remove list from note" })).toHaveCount(0);
    await expect(page.getByRole("toolbar", { name: "Formatting" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Weekly Groceries" })).toBeVisible();
    await expect(page).toHaveScreenshot("note-detail-list-readonly.png", screenshotOptions);
  });

  test("note - autosave indicator after an edit", async ({ page }) => {
    await page.goto("/notes/1");
    await page.waitForLoadState("networkidle");
    const editor = page.getByRole("textbox", { name: "Note content" });
    await expect(editor).toBeVisible();

    await editor.click();
    await page.keyboard.type(" Reboot takes a minute.");
    // The save is debounced, so the indicator passes through "Saving…" first.
    await expect(page.getByRole("status")).toHaveText("Saved");
    await expect(page).toHaveScreenshot("note-autosave-saved.png", screenshotOptions);
  });

  test("note - rename dialog", async ({ page }) => {
    await page.goto("/notes/1");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue("Wifi password");
    await expect(page).toHaveScreenshot("note-rename-dialog.png", screenshotOptions);
  });

  test("note - new note starts as an empty full-height editor", async ({ page }) => {
    await page.goto("/notes/new");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Note content" })).toBeVisible();
    // Nothing is saved — and no note exists — until the first line is finished.
    await expect(page.getByRole("status")).toHaveCount(0);
    await expect(page).toHaveScreenshot("note-new.png", screenshotOptions);
  });

  test("note - created once the first line is finished", async ({ page }) => {
    const createRequests: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/api/notes")) {
        createRequests.push(request.postData() ?? "");
      }
    });

    await page.goto("/notes/new");
    await page.waitForLoadState("networkidle");
    const editor = page.getByRole("textbox", { name: "Note content" });
    await editor.click();

    await page.keyboard.type("Guest wifi password is on the router");
    // The title tracks the first line, capped at six words, before anything is
    // saved — and no note has been created yet.
    await expect(page.getByRole("heading", { name: "Guest wifi password is on the", level: 1 })).toBeVisible();
    expect(createRequests).toHaveLength(0);

    await page.keyboard.press("Enter");
    await expect(page.getByRole("status")).toHaveText("Saved");
    expect(createRequests).toHaveLength(1);
    expect(createRequests[0]).toContain("Guest wifi password is on the");
    await expect(page).toHaveScreenshot("note-new-created.png", screenshotOptions);
  });

  test("note import - pick files", async ({ page }) => {
    await page.goto("/notes/import");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Exporting from Samsung Notes" })).toBeVisible();
    await expect(page.getByText(".txt, .md or .docx — you can pick several at once")).toBeVisible();
    await expect(page).toHaveScreenshot("note-import-pick.png", screenshotOptions);
  });

  test("note import - review list", async ({ page }) => {
    await page.goto("/notes/import");
    await page.waitForLoadState("networkidle");
    // setInputFiles bypasses the input's `accept` filter (no OS dialog is
    // involved), matching how a drag-and-drop delivers files.
    await page.locator('input[type="file"]').setInputFiles([
      { name: "Grocery list.txt", mimeType: "text/plain", buffer: Buffer.from("Milk\nEggs\nBread") },
      { name: "Trip packing.txt", mimeType: "text/plain", buffer: Buffer.from("Passport\nCharger") },
    ]);
    await expect(page.getByText("Grocery list")).toBeVisible();
    await expect(page.getByText("Trip packing")).toBeVisible();
    await expect(page).toHaveScreenshot("note-import-review.png", screenshotOptions);
  });

  test("note import - markdown review", async ({ page }) => {
    const markdown = "# Weekend\n\n- [x] book flight\n- [ ] pack\n\n![map](./img/map.png)";
    await page.goto("/notes/import");
    await page.waitForLoadState("networkidle");
    await page.locator('input[type="file"]').setInputFiles([
      { name: "Weekend plans.md", mimeType: "text/markdown", buffer: Buffer.from(markdown) },
      { name: "Reading list.markdown", mimeType: "text/markdown", buffer: Buffer.from("- Dune\n- Solaris") },
    ]);
    await expect(page.getByText("Weekend plans")).toBeVisible();
    await expect(page.getByText("Reading list")).toBeVisible();
    // The relative image path can't be resolved from an exported .md, so this
    // row carries the dropped-image warning while the other one doesn't.
    await expect(page.getByText("Images stored next to this file weren't imported.")).toBeVisible();
    await expect(page).toHaveScreenshot("note-import-markdown-review.png", screenshotOptions);
  });

  test("home page - notes card", async ({ page }) => {
    await page.route("**/api/home/card-preferences**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: [
            { cardKey: "notes", sortOrder: 0, isVisible: true },
            { cardKey: "lists", sortOrder: 1, isVisible: true },
          ],
        });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Notes" })).toBeVisible();
    await expect(page.getByText("Holiday packing")).toBeVisible();
    await expect(page).toHaveScreenshot("home-notes-card.png", screenshotOptions);
  });

  // ---- Storage (inventory) ----
  //
  // Places can nest (mockStoragePlaces has "Shed" under "Summerhouse") — the
  // place-hierarchy tests below cover the parent picker, breadcrumb link, and
  // child-places section this adds on top of the base CRUD screens.
  //
  // Every test asserts on a distinctive element before taking its screenshot.
  // The snapshot workflow can silently keep a stale baseline — either because a
  // run fails for an unrelated reason (see CLAUDE.md), or because `--update-
  // snapshots` (mode "changed") only rewrites a file when the actual render
  // differs from the baseline by more than maxDiffPixelRatio (0.02): a layout
  // tweak whose affected region is a small share of the full-page screenshot
  // (e.g. removing one heading on an otherwise-short, mostly-blank page) can
  // fall under that threshold and get silently skipped even though the DOM
  // genuinely changed. Either way a plain toHaveScreenshot would pass against
  // the stale image — the explicit assertion fails loudly instead.

  test("storage - overview with places and unplaced items", async ({ page }) => {
    await page.goto("/inventory");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("link", { name: /Basement storage room/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Camping tent/ })).toBeVisible();
    await expect(page.getByText("2 boxes · 4 items")).toBeVisible();
    // Summerhouse has a nested place (Shed), so its child-place count shows too.
    await expect(page.getByText("1 place · 1 box · 1 item")).toBeVisible();
    await expect(page).toHaveScreenshot("storage-overview.png", screenshotOptions);
  });

  test("storage - new place dialog with parent picker", async ({ page }) => {
    await page.goto("/inventory");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "New place" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    // Places can nest (e.g. a shed inside the summerhouse), so a place can be
    // picked as another one's parent — breadcrumb label included for clarity.
    await expect(page.getByLabel("Parent place")).toContainText("Summerhouse");
    await expect(page).toHaveScreenshot("storage-place-dialog.png", screenshotOptions);
  });

  test("storage - overview empty state", async ({ page }) => {
    await page.route("**/api/inventory-storage-units**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.route("**/api/inventory-boxes**", (route) => route.fulfill({ json: [] }));
    await page.route("**/api/inventory-items**", (route) => route.fulfill({ json: [] }));

    await page.goto("/inventory");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(/Nothing stored yet/)).toBeVisible();
    await expect(page).toHaveScreenshot("storage-overview-empty.png", screenshotOptions);
  });

  test("storage - searching items across every place", async ({ page }) => {
    await page.goto("/inventory");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Search all items").fill("parasol");
    await expect(page.getByText("1 match")).toBeVisible();
    await expect(page.getByText("Summerhouse · Box 3")).toBeVisible();
    await expect(page).toHaveScreenshot("storage-overview-search.png", screenshotOptions);
  });

  test("storage - place detail with boxes and loose items", async ({ page }) => {
    await page.goto("/inventory/places/1");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Basement storage room" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Box 1/ })).toBeVisible();
    await expect(page.getByText("Loose items")).toBeVisible();
    // Every place gets a photo gallery; with no photos it shows its add entry point.
    await expect(page.getByRole("button", { name: /Add photo/ })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-place-detail.png", screenshotOptions);
  });

  test("storage - place detail showing a nested child place", async ({ page }) => {
    await page.goto("/inventory/places/2");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Summerhouse" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Shed/ })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-place-detail-children.png", screenshotOptions);
  });

  test("storage - place detail showing the parent breadcrumb", async ({ page }) => {
    await page.goto("/inventory/places/4");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Shed" })).toBeVisible();
    await expect(page.getByRole("link", { name: "‹ Summerhouse" })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-place-detail-nested.png", screenshotOptions);
  });

  test("storage - box detail listing its contents", async ({ page }) => {
    await page.goto("/inventory/boxes/10");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Box 1" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Christmas lights/ })).toBeVisible();
    // Every box gets a photo gallery; with no photos it shows its add entry point.
    await expect(page.getByRole("button", { name: /Add photo/ })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-box-detail.png", screenshotOptions);
  });

  test("storage - box detail with a label shown instead of the 'Box' prefix", async ({ page }) => {
    const labeledBox = {
      id: 13,
      number: 4,
      storageUnitId: 1,
      label: "Christmas decorations",
      householdId: 1,
      createdOn: "2024-01-01T00:00:00Z",
      modifiedOn: null,
      deletedOn: null,
    };
    await page.route(/\/api\/inventory-boxes\/13$/, (route) => route.fulfill({ json: labeledBox }));

    await page.goto("/inventory/boxes/13");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "#4 Christmas decorations" })).toBeVisible();
    // The label already appears in the title above — it shouldn't be repeated as its own line.
    await expect(page.getByText("Christmas decorations", { exact: true })).not.toBeVisible();
    await expect(page).toHaveScreenshot("storage-box-detail-labeled.png", screenshotOptions);
  });

  test("storage - item detail showing where it lives", async ({ page }) => {
    await page.goto("/inventory/items/100");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Christmas lights" })).toBeVisible();
    await expect(page.getByText("Two strings, warm white")).toBeVisible();
    await expect(page.getByRole("link", { name: "Box 1" })).toBeVisible();
    // Present on every item, even with nothing in them yet.
    await expect(page.getByRole("heading", { name: "Custom fields" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Add photo/ })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-item-detail.png", screenshotOptions);
  });

  test("storage - item detail with metadata, warranty badge and a custom field", async ({ page }) => {
    await page.clock.setFixedTime(FIXED_DATE);
    const metadataItem = {
      id: 106,
      name: "Cordless drill",
      description: null,
      boxId: null,
      storageUnitId: null,
      quantity: 2,
      brand: "Bosch",
      model: "PSB 750",
      serialNumber: "SN-4471",
      purchasedOn: "2024-06-01T00:00:00Z",
      purchasePrice: 49.99,
      warrantyExpiresOn: "2025-03-01T00:00:00Z",
      notes: "Keep the charger with it.",
      fields: [{ id: 1, label: "Color", value: "Blue", sortOrder: 0 }],
      createdOn: "2024-01-01T00:00:00Z",
      modifiedOn: null,
    };
    await page.route(/\/api\/inventory-items\/106$/, (route) => route.fulfill({ json: metadataItem }));

    await page.goto("/inventory/items/106");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Cordless drill" })).toBeVisible();
    await expect(page.getByText("Bosch")).toBeVisible();
    await expect(page.getByText(/Warranty expires in 2 months/)).toBeVisible();
    await expect(page.getByLabel("Field label")).toHaveValue("Color");
    await expect(page).toHaveScreenshot("storage-item-detail-metadata.png", screenshotOptions);
  });

  test("storage - item detail with a photo", async ({ page }) => {
    await page.route(/\/api\/inventory-items\/107$/, (route) =>
      route.fulfill({ json: mockPhotoItem })
    );
    await page.route(/\/api\/inventory-items\/107\/attachments$/, (route) =>
      route.fulfill({ json: [mockPhotoAttachment(1, "front")] })
    );

    await page.goto("/inventory/items/107");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Garden gnome" })).toBeVisible();
    await expect(page.getByRole("img", { name: "front" })).toBeVisible();
    // A lone photo gets no dots or counter.
    await expect(page.getByText("1 / 1")).toHaveCount(0);
    await expect(page).toHaveScreenshot("storage-item-detail-photo.png", screenshotOptions);
  });

  test("storage - item detail with a document", async ({ page }) => {
    const documentItem = {
      id: 108,
      name: "Espresso machine",
      description: null,
      boxId: null,
      storageUnitId: null,
      fields: [],
      createdOn: "2024-01-01T00:00:00Z",
      modifiedOn: null,
    };
    await page.route(/\/api\/inventory-items\/108$/, (route) => route.fulfill({ json: documentItem }));
    await page.route(/\/api\/inventory-items\/108\/attachments$/, (route) =>
      route.fulfill({
        json: [
          {
            id: 2,
            name: "manual",
            contentType: "application/pdf",
            kind: "Manual",
            url: "/api/inventory-items/108/attachments/2/download",
            sortOrder: 0,
            createdOn: "2024-01-01T00:00:00Z",
          },
        ],
      })
    );

    await page.goto("/inventory/items/108");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Espresso machine" })).toBeVisible();
    await expect(page.getByRole("button", { name: "manual", exact: true })).toBeVisible();
    await expect(page.getByText("Manual", { exact: true })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-item-detail-document.png", screenshotOptions);
  });

  test("storage - box detail with a photo header", async ({ page }) => {
    await page.route(/\/api\/inventory-boxes\/10\/attachments$/, (route) =>
      route.fulfill({ json: [mockPhotoAttachment(3, "box-front")] })
    );

    await page.goto("/inventory/boxes/10");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Box 1" })).toBeVisible();
    // The gallery names each photo after the attachment, not the box.
    await expect(page.getByRole("img", { name: "box-front" })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-box-detail-photo.png", screenshotOptions);
  });

  test("storage - new item dialog", async ({ page }) => {
    await page.goto("/inventory/boxes/10");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Add item" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByLabel("Box")).toHaveValue("10");
    // Phase 3 addition: metadata fields are collapsed behind this toggle.
    await expect(page.getByRole("button", { name: "Add more details" })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-item-dialog.png", screenshotOptions);
  });

  test("storage - new item dialog with metadata details expanded", async ({ page }) => {
    await page.goto("/inventory/boxes/10");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Add item" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Add more details" }).click();

    await expect(page.getByLabel("Quantity")).toBeVisible();
    await expect(page.getByLabel("Warranty expires")).toBeVisible();
    await expect(page).toHaveScreenshot("storage-item-dialog-details.png", screenshotOptions);
  });

  test("storage - place detail with a photo", async ({ page }) => {
    await page.route(/\/api\/inventory-storage-units\/1\/attachments$/, (route) =>
      route.fulfill({ json: [mockPhotoAttachment(4, "basement-shelves")] })
    );

    await page.goto("/inventory/places/1");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Basement storage room" })).toBeVisible();
    await expect(page.getByRole("img", { name: "basement-shelves" })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-place-detail-photo.png", screenshotOptions);
  });

  test("storage - item detail with several swipeable photos", async ({ page }) => {
    await page.route(/\/api\/inventory-items\/107$/, (route) =>
      route.fulfill({ json: mockPhotoItem })
    );
    await page.route(/\/api\/inventory-items\/107\/attachments$/, (route) =>
      route.fulfill({ json: mockThreePhotos })
    );

    await page.goto("/inventory/items/107");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("img", { name: "front" })).toBeVisible();
    // Dots and a counter only appear once there is more than one photo.
    await expect(page.getByText("1 / 3")).toBeVisible();
    await expect(page.getByRole("button", { name: "Show photo 3" })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-item-detail-photos.png", screenshotOptions);
  });

  test("storage - fullscreen photo viewer", async ({ page }) => {
    await page.route(/\/api\/inventory-items\/107$/, (route) =>
      route.fulfill({ json: mockPhotoItem })
    );
    await page.route(/\/api\/inventory-items\/107\/attachments$/, (route) =>
      route.fulfill({ json: mockThreePhotos })
    );

    await page.goto("/inventory/items/107");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "View back full screen" }).click();

    // Scoped to the dialog: the hero underneath tracks the tapped photo, so its own
    // counter and dots read the same.
    const viewer = page.getByRole("dialog");
    await expect(viewer).toBeVisible();
    await expect(viewer.getByRole("button", { name: "Delete photo" })).toBeVisible();
    // No arrow buttons at this width — the phone viewport swipes instead.
    await expect(viewer.getByText("2 / 3")).toBeVisible();
    await expect(viewer.getByRole("button", { name: "Show photo 3" })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-photo-viewer.png", screenshotOptions);
  });

  test("storage - add photo menu", async ({ page }) => {
    await page.route(/\/api\/inventory-items\/107$/, (route) =>
      route.fulfill({ json: mockPhotoItem })
    );
    await page.route(/\/api\/inventory-items\/107\/attachments$/, (route) =>
      route.fulfill({ json: [mockPhotoAttachment(1, "front")] })
    );

    await page.goto("/inventory/items/107");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /Add photo/ }).click();

    await expect(page.getByRole("menuitem", { name: "Take photo" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Choose from library" })).toBeVisible();
    await expect(page).toHaveScreenshot("storage-add-photo-menu.png", screenshotOptions);
  });

  test("storage - overview rows with thumbnails", async ({ page }) => {
    await page.route("**/api/inventory-storage-units**", (route) =>
      route.fulfill({
        json: mockStoragePlaces.map((place) => ({ ...place, thumbnailUrl: PLACEHOLDER_IMAGE })),
      })
    );
    await page.route("**/api/inventory-items**", (route) =>
      route.fulfill({
        json: mockStorageItems.map((item) => ({ ...item, thumbnailUrl: PLACEHOLDER_IMAGE })),
      })
    );

    await page.goto("/inventory");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("link", { name: /Basement storage room/ })).toBeVisible();
    // One thumbnail per place row plus one per unplaced item.
    await expect(page.locator("a img")).toHaveCount(4);
    await expect(page).toHaveScreenshot("storage-overview-thumbnails.png", screenshotOptions);
  });

  test("storage - new box dialog", async ({ page }) => {
    await page.goto("/inventory/places/1");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Add box" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByLabel("Place")).toContainText("Basement storage room");
    await expect(page).toHaveScreenshot("storage-box-dialog.png", screenshotOptions);
  });

  // ---- Lists ----

  test("lists - with items", async ({ page }) => {
    await page.goto("/lists");
    await page.waitForLoadState("networkidle");
    // A single action shows as a labelled pill rather than a bare + button.
    await expect(page.getByRole("button", { name: "New list" })).toBeVisible();
    await expect(page).toHaveScreenshot(
      "lists-with-items.png",
      screenshotOptions
    );
  });

  test("lists - empty state", async ({ page }) => {
    await page.route("**/api/checklists**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [] });
      } else {
        route.continue();
      }
    });
    await page.goto("/lists");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "lists-empty.png",
      screenshotOptions
    );
  });

  test("list detail - items load error state", async ({ page }) => {
    // The list itself still resolves (it is cached from the lists page in real
    // use), so this is the items-only failure: previously a paused/failed items
    // query rendered nothing at all under the title.
    await page.route(/\/api\/checklists\/\d+\/items/, (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ status: 500, json: { error: "Internal Server Error" } });
      } else {
        route.continue();
      }
    });
    await page.goto("/lists/1");
    await expect(page.getByText("Couldn't load items")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page).toHaveScreenshot("list-detail-items-load-error.png", screenshotOptions);
  });

  test("create list dialog - default (checklist)", async ({ page }) => {
    await page.goto("/lists");
    await page.getByRole("button", { name: "New list" }).click();
    await page.waitForSelector('[role="dialog"]');
    await expect(page).toHaveScreenshot(
      "create-list-dialog-default.png",
      screenshotOptions
    );
  });

  test("create list dialog - from template", async ({ page }) => {
    await page.goto("/lists");
    await page.getByRole("button", { name: "New list" }).click();
    await page.waitForSelector('[role="dialog"]');
    await page.getByRole("button", { name: "From template" }).click();
    // Wait for the template list to load
    await page.getByText("Vacation Packing").waitFor();
    await expect(page).toHaveScreenshot(
      "create-list-dialog-from-template.png",
      screenshotOptions
    );
  });

  test("shopping list detail", async ({ page }) => {
    await page.goto("/lists/1");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: "Page actions" })).toBeVisible();
    // A section's detail page keeps the burger; only deeper pages get a back arrow.
    await expect(page.getByRole("button", { name: /Open menu/ })).toBeVisible();
    await expect(page).toHaveScreenshot(
      "list-detail.png",
      screenshotOptions
    );
  });

  test("list detail - created from template", async ({ page }) => {
    await page.goto("/lists/4");
    // The "From template: …" indicator resolves the template name asynchronously
    await page.getByText("From template: Vacation Packing").waitFor();
    await expect(page).toHaveScreenshot(
      "list-detail-from-template.png",
      screenshotOptions
    );
  });

  test("shopping list detail - fresh list without recipe items", async ({ page }) => {
    // Nothing checked yet and no recipe items: no "By recipe" toggle, and the
    // floating button is a lone "Edit items" pill rather than the + dial.
    await page.route(/\/api\/checklists\/1\/items/, (route) =>
      route.fulfill({ json: mockFreshShoppingListItems })
    );
    await page.goto("/lists/1");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Bananas")).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit items" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Group by recipe" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Complete list" })).toHaveCount(0);
    await expect(page).toHaveScreenshot(
      "list-detail-fresh.png",
      screenshotOptions
    );
  });

  test("shopping list detail - grouped by recipe view", async ({ page }) => {
    await page.goto("/lists/1");
    await page.waitForSelector('[aria-label="Group by recipe"]');
    await page.getByRole("button", { name: "Group by recipe" }).click();
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "list-detail-grouped.png",
      screenshotOptions
    );
  });

  test("general checklist detail", async ({ page }) => {
    await page.route(/\/api\/checklists\/3\/items/, (route) =>
      route.fulfill({ json: mockGeneralChecklistItems })
    );
    await page.goto("/lists/3");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "list-detail-general.png",
      screenshotOptions
    );
  });

  test("general checklist detail - close list action", async ({ page }) => {
    await page.route(/\/api\/checklists\/3\/items/, (route) =>
      route.fulfill({ json: mockGeneralChecklistItemsAllChecked })
    );
    await page.goto("/lists/3");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "list-detail-general-closeable.png",
      screenshotOptions
    );
  });

  test("shopping list detail - floating actions expanded", async ({ page }) => {
    await page.goto("/lists/1");
    await page.waitForLoadState("networkidle");
    // Two actions collapse behind the + button; "Complete list" is primary, so
    // it sits nearest the button with the accent colour.
    await page.getByRole("button", { name: "Page actions" }).click();
    await expect(page.getByRole("button", { name: "Complete list" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit items" })).toBeVisible();
    await expect(page).toHaveScreenshot("list-detail-actions-open.png", screenshotOptions);
  });

  test("general checklist detail - ordering ui in edit mode", async ({ page }) => {
    await page.route(/\/api\/checklists\/3\/items/, (route) =>
      route.fulfill({ json: mockGeneralChecklistItems })
    );
    await page.goto("/lists/3");
    await new PageActions(page).click("Edit items");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
    await expect(page).toHaveScreenshot(
      "list-detail-general-edit-ordering.png",
      screenshotOptions
    );
  });

  test("general checklist detail - most recently checked item on top", async ({ page }) => {
    await page.route(/\/api\/checklists\/3\/items/, (route) =>
      route.fulfill({ json: mockGeneralChecklistItemsMultiChecked })
    );
    await page.goto("/lists/3");
    await page.waitForLoadState("networkidle");

    // "Measure twice" was checked latest (11:00) so it sits above "Buy nails"
    // (09:00), even though "Buy nails" comes first in the API response.
    await expect(page.getByRole("listitem")).toHaveText([
      "Get a hammer",
      "Measure twice",
      "Buy nails",
    ]);
    await expect(page).toHaveScreenshot(
      "list-detail-general-recently-checked-first.png",
      screenshotOptions
    );
  });

  test("shopping list - edit mode done button", async ({ page }) => {
    await page.goto("/lists/1");
    await new PageActions(page).click("Edit items");
    await page.waitForLoadState("networkidle");
    // Blur the auto-focused add box so the usuals dropdown doesn't cover the list.
    await page.getByPlaceholder("Add an item...").blur();
    await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
    await expect(page).toHaveScreenshot(
      "list-detail-edit-done.png",
      screenshotOptions
    );
  });

  test("shopping list - typo-tolerant item suggestions", async ({ page }) => {
    // Baseline regenerated from scratch after correcting the scenario below.
    await page.goto("/lists/1");
    await new PageActions(page).click("Edit items");

    // "buttr" is a typo for the "Butter" recommendation (which is not already on
    // this list), so the ranked, typo-tolerant search still surfaces it in the
    // suggestion dropdown.
    await page.getByPlaceholder("Add an item...").fill("buttr");
    await expect(page.getByRole("button", { name: "Add Butter" })).toHaveText("Butter1 pk");

    await expect(page).toHaveScreenshot(
      "list-detail-typo-suggestions.png",
      screenshotOptions
    );
  });

  test("shopping list - usual items on focus", async ({ page }) => {
    await page.goto("/lists/1");
    await new PageActions(page).click("Edit items");

    // The add box auto-focuses; with nothing typed it lists the most-added items
    // with their usual quantity, minus anything already on the list ("Milk").
    const suggestions = page.getByRole("listbox", { name: "Item suggestions" });
    await expect(suggestions.getByRole("option")).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Add Coffee" })).toHaveText("Coffee500 g");
    await expect(page.getByRole("button", { name: "Add Milk" })).toHaveCount(0);

    await expect(page).toHaveScreenshot(
      "list-detail-usual-suggestions.png",
      screenshotOptions
    );
  });

  test("shopping list - typed name as the top suggestion", async ({ page }) => {
    await page.goto("/lists/1");
    await new PageActions(page).click("Edit items");

    // While the name box has focus, Unit and + collapse so the box takes the
    // row, and what was typed sits on top of the matches as a suggestion.
    // "oat" is not on the list, so the "Oat milk" match stays too.
    await page.getByPlaceholder("Add an item...").fill("oat");
    const options = page.getByRole("listbox", { name: "Item suggestions" }).getByRole("option");
    await expect(options.first().getByRole("button", { name: "Add oat" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Oat milk" })).toBeVisible();
    await expect(page.getByPlaceholder("Unit")).toBeHidden();
    await expect(page.getByRole("button", { name: "Add item" })).toBeHidden();

    await expect(page).toHaveScreenshot(
      "list-detail-typed-suggestion-compact.png",
      screenshotOptions
    );
  });

  test("shopping list - pencil brings back Unit and add button", async ({ page }) => {
    await page.goto("/lists/1");
    await new PageActions(page).click("Edit items");

    await page.getByPlaceholder("Add an item...").fill("oat");
    await page.getByRole("button", { name: "Adjust Oat milk before adding" }).click();
    await expect(page.getByPlaceholder("Qty")).toBeFocused();
    await expect(page.getByPlaceholder("Unit")).toHaveValue("L");
    await expect(page.getByRole("button", { name: "Add item" })).toBeVisible();

    await expect(page).toHaveScreenshot(
      "list-detail-add-row-expanded.png",
      screenshotOptions
    );
  });

  test("shopping list - typed item already on the list", async ({ page }) => {
    await page.goto("/lists/1");
    await new PageActions(page).click("Edit items");

    await page.getByPlaceholder("Add an item...").fill("milk");
    await expect(page.getByText("Already on the list")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Oat milk" })).toBeVisible();
    // The blank-query usuals must be gone, not lingering until the search lands.
    await expect(page.getByRole("button", { name: "Add Butter" })).toHaveCount(0);

    await expect(page).toHaveScreenshot(
      "list-detail-suggestion-already-on-list.png",
      screenshotOptions
    );
  });

  // ---- Offline mode ----

  test("offline banner - visible when offline", async ({ page }) => {
    // Force navigator.onLine to false before any app JS runs, so useOnlineStatus
    // reports offline on first render without needing real network disruption
    // (which would also break the mocked API routes below).
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "onLine", { get: () => false, configurable: true });
    });
    await page.goto("/lists");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("offline-banner.png", screenshotOptions);
  });

  test("shopping list - item pending sync while offline", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "onLine", { get: () => false, configurable: true });
    });
    await page.goto("/lists/1");
    await new PageActions(page).click("Edit items");
    await page.waitForLoadState("networkidle");

    // Adding an item while offline queues it in the outbox and renders it
    // immediately (optimistic update) with a pending-sync indicator.
    await page.getByPlaceholder("Add an item...").fill("Offline Item");
    await page.getByPlaceholder("Add an item...").press("Enter");
    await page.getByText("Offline Item").waitFor();
    await page.waitForSelector('[aria-label="Pending sync"]');

    await expect(page).toHaveScreenshot(
      "list-detail-pending-sync.png",
      screenshotOptions
    );
  });

  test("home page - edit options disabled while offline", async ({ page }) => {
    // Force navigator.onLine to false before any app JS runs (see the offline banner
    // test above for why this — rather than a real network cut — is enough here:
    // useOnlineStatus reads navigator.onLine directly, so the disabled/title state on
    // the Create and Customize buttons reflects it immediately on first render).
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "onLine", { get: () => false, configurable: true });
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("home-offline-disabled.png", screenshotOptions);
  });

  // ---- Recipes ----

  test("recipes - with items", async ({ page }) => {
    await page.goto("/recipes");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "recipes-with-items.png",
      screenshotOptions
    );
  });

  test("recipes - empty state", async ({ page }) => {
    await page.route("**/api/recipes**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [] });
      } else {
        route.continue();
      }
    });
    await page.goto("/recipes");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("recipes-empty.png", screenshotOptions);
  });

  test("new recipe - mode selection", async ({ page }) => {
    await page.goto("/recipes/new");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "recipes-new-mode-selection.png",
      screenshotOptions
    );
  });

  test("new recipe - scan from photo (pick phase)", async ({ page }) => {
    await page.goto("/recipes/new");
    await page.getByRole("button", { name: /scan from photo/i }).click();
    await expect(page.getByText("Take or choose a photo")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "recipes-new-photo-pick.png",
      screenshotOptions
    );
  });

  // ---- Bills ----

  test("bills - with data", async ({ page }) => {
    await page.goto("/bills");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("bills-with-data.png", screenshotOptions);
  });

  test("bills - empty state", async ({ page }) => {
    await page.route("**/api/bills**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [] });
      } else {
        route.continue();
      }
    });
    await page.route("**/api/bills/summary**", (route) =>
      route.fulfill({ json: emptyBillSummary })
    );
    await page.goto("/bills");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("bills-empty.png", screenshotOptions);
  });

  test("new bill - default one-time state", async ({ page }) => {
    await page.goto("/bills/new");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: "One-time" })).toHaveClass(/bg-gray-600/);
    await expect(page.getByLabel("Frequency")).not.toBeVisible();
    await expect(page).toHaveScreenshot("bill-new-onetime.png", screenshotOptions);
  });

  test("new bill - recurring state shows frequency", async ({ page }) => {
    await page.goto("/bills/new");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Recurring" }).click();
    await expect(page.getByLabel("Frequency")).toBeVisible();
    await expect(page).toHaveScreenshot("bill-new-recurring.png", screenshotOptions);
  });

  test("edit bill - recurring form pre-filled", async ({ page }) => {
    await page.route(/\/api\/bills\/5$/, (route) =>
      route.fulfill({ json: mockRecurringBillWithPriceRange })
    );
    await page.goto("/bills/5/edit");
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#edit-bill-name")).toHaveValue("Electricity");
    await expect(page.getByRole("button", { name: "Go back" })).toBeVisible();
    await expect(page).toHaveScreenshot("bill-edit.png", screenshotOptions);
  });

  test("bill detail - price history with a date range", async ({ page }) => {
    await page.route(/\/api\/bills\/5$/, (route) =>
      route.fulfill({ json: mockRecurringBillWithPriceRange })
    );
    await page.route(/\/api\/bills\/5\/price-history/, (route) =>
      route.fulfill({ json: mockBillPriceRangeHistory })
    );
    await page.route(/\/api\/bills\/5\/attachments/, (route) =>
      route.fulfill({ json: [] })
    );
    await page.goto("/bills/5");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(/–/)).toBeVisible();
    await expect(page).toHaveScreenshot("bill-detail-price-range.png", screenshotOptions);
  });

  // ---- Food Plans ----

  test("food plans - with entries", async ({ page }) => {
    await page.goto("/food-plans");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
    // The page's one action is a labelled floating button; settings moved to ⋮.
    await expect(page.getByRole("button", { name: "Add to shopping list" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Food plan settings" })).toHaveCount(0);
    await expect(page).toHaveScreenshot(
      "food-plans-with-entries.png",
      foodPlanScreenshotOptions
    );
  });

  test("food plans - empty state", async ({ page }) => {
    await page.route("**/api/food-plan/entries**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.goto("/food-plans");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "food-plans-empty.png",
      foodPlanScreenshotOptions
    );
  });

  // Monday 2025-01-13 has Pasta Carbonara + a note in the mock data.
  test("food plans - day dialog with entries and note", async ({ page }) => {
    await page.goto("/food-plans");
    // Pinned by date: with ±8 weeks loaded there are many "mandag" rows.
    await page.locator('[data-day="2025-01-13"]').click();
    await page.waitForSelector('[aria-label="Close dialog"]');
    await expect(page).toHaveScreenshot(
      "food-plans-day-dialog-with-entries.png",
      foodPlanScreenshotOptions
    );
  });

  // Thursday 2025-01-09 (past, no entries in the mock data).
  test("food plans - day dialog empty day", async ({ page }) => {
    await page.goto("/food-plans");
    // The past Thursday (Jan 9) — an upcoming one would auto-open suggestions.
    await page.locator('[data-day="2025-01-09"]').click();
    await page.waitForSelector('[aria-label="Close dialog"]');
    await expect(page).toHaveScreenshot(
      "food-plans-day-dialog-empty.png",
      foodPlanScreenshotOptions
    );
  });

  // Empty upcoming day → dialog opens with ranked suggestions (names + reasons) and
  // the calendar behind shows the dashed "Suggest meal" chips on empty days.
  // NB: many torsdag rows are rendered; target the upcoming one via its full
  // "torsdag, i morgen" label — past ones do not auto-open suggestions.
  test("food plans - day dialog ranked suggestions", async ({ page }) => {
    await page.route("**/api/food-plan/entries**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.goto("/food-plans");
    await page.waitForSelector('button[aria-label="torsdag, i morgen"]');
    await page.getByRole("button", { name: "torsdag, i morgen" }).click();
    await page.getByText("Suggestions", { exact: true }).waitFor();
    await expect(page).toHaveScreenshot(
      "food-plans-day-dialog-suggestions.png",
      foodPlanScreenshotOptions
    );
  });

  // Add-to-shopping-list wizard. Step 1: the next four weeks' recipes, each
  // once with its days; coming-week recipes not yet added start at 1, the rest
  // (Chicken Stir Fry, added before) at 0. Step 2: the lists to add to.
  test("food plans - add to shopping list wizard", async ({ page }) => {
    await page.route("**/api/food-plan/entries**", (route) =>
      route.fulfill({
        json: [
          { id: 3, date: "2025-01-15", name: "Beef Tacos", recipeId: 3, addedToShoppingListOn: null },
          { id: 4, date: "2025-01-16", name: "Chicken Stir Fry", recipeId: 2, addedToShoppingListOn: "2025-01-14T10:00:00Z" },
          { id: 5, date: "2025-01-17", name: "Pasta Carbonara", recipeId: 1, addedToShoppingListOn: null },
          { id: 6, date: "2025-01-19", name: "Beef Tacos", recipeId: 3, addedToShoppingListOn: null },
        ],
      })
    );
    await page.goto("/food-plans");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Add to shopping list" }).click();
    await expect(page.getByRole("button", { name: "Increase multiplier for Beef Tacos" })).toBeVisible();
    await expect(page.getByText(/added before/)).toBeVisible();
    await expect(page).toHaveScreenshot(
      "food-plans-add-to-shopping-list-recipes.png",
      foodPlanScreenshotOptions
    );

    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("button", { name: "Weekly Groceries" })).toBeVisible();
    await expect(page).toHaveScreenshot(
      "food-plans-add-to-shopping-list-lists.png",
      foodPlanScreenshotOptions
    );
  });

  // Settings page with the suggestion tuning fields and seasonal tag rules.
  test("food plans - settings suggestions and seasonal tags", async ({ page }) => {
    await page.goto("/food-plans/settings");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "food-plans-settings-suggestions.png",
      screenshotOptions
    );
  });

  // ---- Profile ----

  test("profile page", async ({ page }) => {
    await page.goto("/profile");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("profile.png", screenshotOptions);
  });

  // ---- Admin ----

  test("admin search index page", async ({ page }) => {
    await page.goto("/admin/search-index");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("admin-search-index.png", screenshotOptions);
  });

  // ---- Household Config: Lists ----

  test("household suggestions page - with recommendations", async ({ page }) => {
    await page.goto("/households/1/lists/suggestions");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "household-suggestions-with-data.png",
      screenshotOptions
    );
  });

  test("household suggestions page - editing a hidden recipe item", async ({ page }) => {
    await page.goto("/households/1/lists/suggestions");
    await page.waitForLoadState("networkidle");
    // Open edit on the recipe-seeded (hidden) recommendation to reveal the
    // "Show in autocomplete suggestions" toggle, unchecked for a hidden item.
    const row = page.locator("li", { hasText: "Boneless chicken breasts" });
    await row.getByRole("button", { name: "Edit suggestion" }).click();
    await expect(
      page.getByText("Show in autocomplete suggestions")
    ).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-suggestions-edit-hidden.png",
      screenshotOptions
    );
  });

  test("household suggestions page - empty state", async ({ page }) => {
    await page.route("**/api/shopping-list-recommendations**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.goto("/households/1/lists/suggestions");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "household-suggestions-empty.png",
      screenshotOptions
    );
  });

  test("household suggestions page - filtered by a single list", async ({ page }) => {
    await page.goto("/households/1/lists/suggestions");
    await page.waitForLoadState("networkidle");
    // Scope to one list: shows that list's own + shared suggestions, the list
    // badges, and the enabled bulk scope actions (Move all / Clear list).
    await page.getByLabel("Filter by list").selectOption("1");
    await expect(
      page.getByRole("button", { name: "Delete all suggestions in this scope" })
    ).toBeEnabled();
    await expect(page).toHaveScreenshot(
      "household-suggestions-filtered-by-list.png",
      screenshotOptions
    );
  });

  test("household suggestions page - move suggestions dialog", async ({ page }) => {
    await page.goto("/households/1/lists/suggestions");
    await page.waitForLoadState("networkidle");
    // Scope to a list, then open the bulk "Move all to…" dialog with its
    // destination picker.
    await page.getByLabel("Filter by list").selectOption("1");
    await page.getByRole("button", { name: /Move all suggestions in this scope/ }).click();
    await expect(page.getByLabel("Move destination")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-suggestions-move-dialog.png",
      screenshotOptions
    );
  });

  test("household suggestions page - find duplicates overview", async ({ page }) => {
    await page.goto("/households/1/lists/suggestions");
    await page.waitForLoadState("networkidle");
    // Open the duplicate-review dialog: it opens on an overview listing every
    // near-duplicate group so a manager can start from any one.
    await page.getByRole("button", { name: "Review duplicate suggestions" }).click();
    await expect(page.getByText("2 groups to review — pick one to merge.")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-suggestions-merge-duplicates-overview.png",
      screenshotOptions
    );
  });

  test("household suggestions page - find duplicates dialog", async ({ page }) => {
    await page.goto("/households/1/lists/suggestions");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Review duplicate suggestions" }).click();
    // Pick a group from the overview to open its merge editor, where a manager
    // picks the one to keep and merges the rest into it.
    await page.getByRole("button", { name: /Tomato, Tomatoe/ }).click();
    await expect(page.getByText("Group 1 of 2")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-suggestions-merge-duplicates.png",
      screenshotOptions
    );
  });

  test("household suggestions page - merge duplicates with a member deselected", async ({ page }) => {
    // Override with a real-world over-grouped cluster: peas variants plus "Frosne rejer"
    // (frozen shrimp), which only shares the modifier word "Frosne". Registered in the
    // test body so it wins over setupApiMocks' /duplicates route.
    await page.route("**/api/shopping-list-recommendations/duplicates**", (route) =>
      route.fulfill({ json: [
        { members: [
          { id: 301, name: "Frosne ærter", categoryId: null, includeInSuggestions: true, shoppingListId: null },
          { id: 302, name: "Friske ærter", categoryId: null, includeInSuggestions: true, shoppingListId: null },
          { id: 303, name: "frosne ekstra fine ærter", categoryId: null, includeInSuggestions: true, shoppingListId: null },
          { id: 304, name: "Frosne rejer", categoryId: null, includeInSuggestions: true, shoppingListId: null },
        ] },
      ] })
    );
    await page.goto("/households/1/lists/suggestions");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Review duplicate suggestions" }).click();
    // Open the single over-grouped cluster from the overview.
    await page.getByRole("button", { name: /Frosne ærter/ }).click();
    await expect(page.getByText("Group 1 of 1")).toBeVisible();
    // Exclude the frozen shrimp so only the peas get merged.
    await page.getByRole("checkbox", { name: "Include Frosne rejer" }).click();
    await expect(page).toHaveScreenshot(
      "household-suggestions-merge-duplicates-deselected.png",
      screenshotOptions
    );
  });

  test("household suggestions page - import & export tab", async ({ page }) => {
    await page.goto("/households/1/lists/suggestions?tab=import-export");
    await page.waitForLoadState("networkidle");
    // The dedicated Import & Export tab: roomy export/import sections plus the
    // collapsed AI-categorization prompt.
    await expect(page.getByRole("button", { name: "Import from file" })).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-suggestions-import-export.png",
      screenshotOptions
    );
  });

  test("household suggestions page - import & export AI prompt", async ({ page }) => {
    await page.goto("/households/1/lists/suggestions?tab=import-export");
    await page.waitForLoadState("networkidle");
    // Expand the AI-categorization prompt, which a manager can copy to have an AI
    // fill in each item's category. It sits in a height-capped scroll box.
    await page.getByRole("button", { name: /Show prompt/ }).click();
    await expect(page.getByRole("button", { name: "Copy AI instructions" })).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-suggestions-import-export-ai-prompt.png",
      screenshotOptions
    );
  });

  test("household suggestions page - categories tab with data", async ({ page }) => {
    await page.route("**/api/suggestion-categories**", (route) =>
      route.fulfill({ json: [
        { id: 1, name: "Dairy", sortOrder: 0 },
        { id: 2, name: "Produce", sortOrder: 1 },
        { id: 3, name: "Bakery", sortOrder: 2 },
      ] })
    );
    await page.goto("/households/1/lists/suggestions?tab=categories");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "household-suggestions-categories-tab.png",
      screenshotOptions
    );
  });

  test("household suggestions page - categories tab empty state", async ({ page }) => {
    await page.goto("/households/1/lists/suggestions?tab=categories");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "household-suggestions-categories-tab-empty.png",
      screenshotOptions
    );
  });

  // ---- Household Config: Units ----

  test("household units page - with units", async ({ page }) => {
    await page.goto("/households/1/units");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "household-units-with-data.png",
      screenshotOptions
    );
  });

  test("household units page - empty state", async ({ page }) => {
    await page.route("**/api/units**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.goto("/households/1/units");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "household-units-empty.png",
      screenshotOptions
    );
  });

  // ---- Household Config: Templates ----

  test("household templates page - with templates", async ({ page }) => {
    await page.goto("/households/1/lists/templates");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "household-templates-with-data.png",
      screenshotOptions
    );
  });

  test("household templates page - empty state", async ({ page }) => {
    await page.route("**/api/checklists/templates**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.goto("/households/1/lists/templates");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "household-templates-empty.png",
      screenshotOptions
    );
  });

  test("create template dialog - default (checklist)", async ({ page }) => {
    await page.goto("/households/1/lists/templates");
    await page.getByRole("button", { name: "New template" }).click();
    await page.waitForSelector('[role="dialog"]');
    await expect(page).toHaveScreenshot(
      "create-template-dialog-default.png",
      screenshotOptions
    );
  });

  // ---- Household Config: Recipes ----

  test("household recipe tags page", async ({ page }) => {
    await page.goto("/households/1/recipes/tags");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "household-recipe-tags.png",
      screenshotOptions
    );
  });

  // ---- Household Config: Search ----

  test("household search index page - with data", async ({ page }) => {
    await page.goto("/households/1/search");
    await page.waitForLoadState("networkidle");
    // Asserted explicitly (not just left to the screenshot) since a stale
    // baseline predating this button previously masked its absence — see
    // CLAUDE.md's "Regenerating a single visual snapshot" gotcha. Frontend
    // CI's own Visual Snapshot Tests job also fails once on the push that
    // deletes a baseline (it compares against the checked-out commit, not
    // the update-visual-snapshots bot commit that follows) — expected, not
    // a regression; resolves once the bot commit lands and CI reruns on a
    // tip that includes it.
    await expect(page.getByRole("button", { name: /Rebuild/ })).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-search-index-with-data.png",
      screenshotOptions
    );
  });

  test("household search index page - empty state", async ({ page }) => {
    await page.route("**/api/search/overview**", (route) =>
      route.fulfill({ json: { totalDocuments: 0, byType: [], lastIndexedOn: null } })
    );
    await page.goto("/households/1/search");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: /Rebuild/ })).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-search-index-empty.png",
      screenshotOptions
    );
  });

  // ---- Household Config: Claude (MCP) ----

  test("household claude page - with tokens", async ({ page }) => {
    await page.goto("/households/1/claude");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Claude on my phone")).toBeVisible();
    await expect(page.getByText("Connector URL")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-claude-with-tokens.png",
      screenshotOptions
    );
  });

  test("household claude page - new token shown once", async ({ page }) => {
    await page.goto("/households/1/claude");
    await page.waitForLoadState("networkidle");
    await new PageActions(page).click("New token");
    await page.getByRole("button", { name: "Create token" }).click();
    await expect(page.getByText(/You won.t be able to see it again/)).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-claude-new-token.png",
      screenshotOptions
    );
  });

  test("household claude page - empty state", async ({ page }) => {
    await page.route("**/api/personal-access-tokens**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.goto("/households/1/claude");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("No tokens yet.")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "household-claude-empty.png",
      screenshotOptions
    );
  });

  // ---- Notifications ----
  //
  // Each of these asserts on the element it exists to capture BEFORE taking the
  // screenshot: a baseline that silently went stale (see CLAUDE.md's
  // stale-baseline gotcha) would otherwise keep passing while showing the
  // pre-feature page.

  test("notifications - inbox", async ({ page }) => {
    await page.goto("/notifications");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Bin day moved to Thursday")).toBeVisible();
    await expect(page.getByRole("button", { name: /mark all read/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send an announcement" })).toBeVisible();
    await expect(page).toHaveScreenshot("notifications-inbox.png", screenshotOptions);
  });

  test("notifications - all read", async ({ page }) => {
    // Every notification read: the mark-all-read control is gone and the unread
    // highlight/dot are off, which is a distinct visual state from the inbox.
    await page.route("**/api/notifications**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: mockNotifications.map((n) => ({
            ...n,
            readOn: n.readOn ?? "2025-01-15T09:00:00Z",
          })),
        });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });
    await page.goto("/notifications");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Bin day moved to Thursday")).toBeVisible();
    await expect(page.getByRole("button", { name: /mark all read/i })).toBeHidden();
    await expect(page).toHaveScreenshot("notifications-all-read.png", screenshotOptions);
  });

  test("notifications - empty state", async ({ page }) => {
    await page.route("**/api/notifications**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [] });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });
    await page.goto("/notifications");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(/Nothing here yet/)).toBeVisible();
    await expect(page).toHaveScreenshot("notifications-empty.png", screenshotOptions);
  });

  test("notifications - unread badge on the burger menu", async ({ page }) => {
    // The default mocks return a zero count so every other snapshot shows a
    // bare burger; these two are the only places the badge is exercised.
    await page.route("**/api/notifications/unread-count**", (route) =>
      route.fulfill({ json: { count: 4 } })
    );
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(
      page.getByRole("button", { name: "Open menu, 4 unread notifications" })
    ).toBeVisible();
    await expect(page.getByText("No renovation projects yet")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "notifications-burger-badge.png",
      screenshotOptions
    );
  });

  test("notifications - unread badge on the drawer entry", async ({ page }) => {
    await page.route("**/api/notifications/unread-count**", (route) =>
      route.fulfill({ json: { count: 4 } })
    );
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /Open menu/ }).click();
    await expect(
      page.getByRole("dialog").getByRole("button", { name: "Notifications, 4 unread" })
    ).toBeVisible();
    await expect(page.getByText("No renovation projects yet")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "notifications-drawer-badge.png",
      screenshotOptions
    );
  });

  test("notifications - send announcement dialog", async ({ page }) => {
    // mockHouseholds[0] is an Owner, so the manager-only send action is present.
    await page.goto("/notifications");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Send an announcement" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByLabel("Title")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "notifications-send-dialog.png",
      screenshotOptions
    );
  });

  test("notifications - sent history", async ({ page }) => {
    await page.goto("/notifications/sent");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Bin day moved to Thursday")).toBeVisible();
    // Reach is the reason this page exists — assert it directly so a stale
    // baseline can't pass while showing a list without it.
    await expect(page.getByText(/4 recipients · 2 read/)).toBeVisible();
    await expect(page).toHaveScreenshot(
      "notifications-sent.png",
      screenshotOptions
    );
  });

  test("notifications - sent history, nothing sent yet", async ({ page }) => {
    await page.route("**/api/notifications/sent**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.goto("/notifications/sent");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(/haven't sent any announcements yet/)).toBeVisible();
    await expect(page).toHaveScreenshot(
      "notifications-sent-empty.png",
      screenshotOptions
    );
  });

  test("notifications - inbox as a plain member", async ({ page }) => {
    // A Member sees no send action — the announcement endpoint is manager-only.
    await page.route("**/api/households**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [{ ...mockHouseholds[0], role: "Member" }] });
      } else {
        route.continue();
      }
    });
    await page.goto("/notifications");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Bin day moved to Thursday")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Send an announcement" })
    ).toBeHidden();
    await page.getByRole("button", { name: "More options" }).click();
    await expect(page.getByRole("menuitem", { name: "Notification settings" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Sent announcements" })).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(page).toHaveScreenshot(
      "notifications-inbox-member.png",
      screenshotOptions
    );
  });

  test("notifications - settings", async ({ page }) => {
    // Supported but not subscribed: the device card offers "Turn on" and the
    // per-category push switches are still hidden.
    await stubPushSupport(page, null);
    await page.goto("/notifications/settings");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("switch", { name: "Announcements" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Household members" })).toBeVisible();
    await expect(page.getByRole("button", { name: /turn on/i })).toBeVisible();
    await expect(page).toHaveScreenshot(
      "notifications-settings.png",
      screenshotOptions
    );
  });

  test("notifications - settings with push enabled on this device", async ({ page }) => {
    // Pretend the browser already holds a subscription. There's no way to mint
    // a real one against a fake VAPID key, and the state worth capturing is
    // what subscribing reveals: the per-category "also notify this device"
    // switches, which don't exist until then.
    await stubPushSupport(page, { endpoint: "https://push.example.com/visual" });
    await page.goto("/notifications/settings");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: /turn off/i })).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Also notify this device about Announcements" })
    ).toBeVisible();
    await expect(page).toHaveScreenshot(
      "notifications-settings-push-on.png",
      screenshotOptions
    );
  });

  // ---- Households ----

  test("households page - with multiple households", async ({ page }) => {
    await page.goto("/households");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "households-with-data.png",
      screenshotOptions
    );
  });

  test("households page - single active household", async ({ page }) => {
    await page.route("**/api/households**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [mockHouseholds[0]] });
      } else {
        route.continue();
      }
    });
    await page.goto("/households");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "households-single.png",
      screenshotOptions
    );
  });

  test("households page - empty state", async ({ page }) => {
    await page.route("**/api/households**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [] });
      } else {
        route.continue();
      }
    });
    await page.goto("/households");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "households-empty.png",
      screenshotOptions
    );
  });

  test("household detail page - with members", async ({ page }) => {
    await page.goto("/households/1");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "household-detail-with-members.png",
      screenshotOptions
    );
  });

  test("households page - with pending invitations", async ({ page }) => {
    await page.route("**/api/auth/invites/me", (route) =>
      route.fulfill({ json: mockPendingInvites })
    );
    await page.goto("/households");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "households-with-pending-invitations.png",
      screenshotOptions
    );
  });

  test("household detail page - invite dialog open", async ({ page }) => {
    await page.goto("/households/1");
    await page.waitForSelector('button:has-text("Invite member")');
    await page.getByRole("button", { name: /invite member/i }).click();
    await page.waitForSelector('[role="dialog"]');
    await expect(page).toHaveScreenshot(
      "household-detail-invite-dialog.png",
      screenshotOptions
    );
  });

  test("register page - accept invitation (logged in user)", async ({ page }) => {
    await page.goto("/register?token=test-invite-token");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot(
      "register-accept-invitation.png",
      screenshotOptions
    );
  });

  // ---- Navigation / Back Button ----

  test("navigation - hamburger menu open", async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => window.history.length > 1);
    await page.getByRole("button", { name: /open menu/i }).click();
    await page.waitForSelector('[role="dialog"]');
    // Assert a nav entry explicitly: one extra row still lands under the
    // config's 2% maxDiffPixelRatio, so adding one does NOT fail this
    // comparison and the baseline silently keeps its pre-change contents.
    await expect(page.getByRole("dialog").getByRole("button", { name: "Notes" })).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Renovation" })).toBeVisible();
    await expect(page.getByText("No renovation projects yet")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "navigation-drawer-open.png",
      screenshotOptions
    );
  });

  test("household detail page - loading state", async ({ page }) => {
    // Override household detail to never resolve so we get loading state
    await page.route(/\/api\/households\/\d+$/, () => {
      // intentionally hang to show loading state
    });
    await page.goto("/households/1");
    // Don't wait for networkidle — capture the loading state
    await page.waitForLoadState("domcontentloaded");
    await expect(page).toHaveScreenshot(
      "household-detail-loading.png",
      screenshotOptions
    );
  });

  // ---- Share Recipe Dialog ----

  test("recipe share dialog - initial (empty shares)", async ({ page }) => {
    await page.goto("/recipes/1");
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Share recipe" }).click();
    await page.waitForSelector('[role="dialog"]');
    await expect(page).toHaveScreenshot("share-dialog-initial.png", screenshotOptions);
  });

  test("recipe share dialog - existing shares listed", async ({ page }) => {
    await page.route(/\/api\/recipes\/\d+\/shares/, (route) =>
      route.fulfill({ json: mockRecipeShares })
    );
    await page.goto("/recipes/1");
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Share recipe" }).click();
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("share-dialog-with-shares.png", screenshotOptions);
  });

  test("recipe share dialog - share with user tab", async ({ page }) => {
    await page.goto("/recipes/1");
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Share recipe" }).click();
    await page.waitForSelector('[role="dialog"]');
    await page.getByRole("button", { name: /share with user/i }).click();
    await expect(page).toHaveScreenshot("share-dialog-user-tab.png", screenshotOptions);
  });

  // ---- Floating action button ----

  test("recipe detail - floating actions expanded", async ({ page }) => {
    await page.goto("/recipes/1");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Page actions" }).click();
    for (const name of ["Start cooking", "Add to food plan", "Add to shopping list", "Edit recipe"]) {
      await expect(page.getByRole("button", { name })).toBeVisible();
    }
    await expect(page).toHaveScreenshot("recipe-detail-actions-open.png", screenshotOptions);
  });

  test("recipe detail - header menu keeps share and delete", async ({ page }) => {
    await page.goto("/recipes/1");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "More options" }).click();
    await expect(page.getByRole("menuitem", { name: "Share recipe" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /Delete Recipe/i })).toBeVisible();
    await expect(page).toHaveScreenshot("recipe-detail-header-menu.png", screenshotOptions);
  });

  // ---- Recipe Edit Mode (issue #621: merged into the detail page, no Done button) ----

  test("recipe detail page - edit mode", async ({ page }) => {
    // /api/recipes/1 (exact) is the per-resource GET used by edit mode; more
    // specific than the general /api/recipes/\d+/ catch-all, so it's
    // registered after setupApiMocks for higher LIFO priority.
    await page.route(/\/api\/recipes\/\d+\/ingredients$/, (route) =>
      route.fulfill({
        json: [
          { id: 1, name: "Spaghetti", amount: 200, unit: "g", recipeId: 1 },
          { id: 2, name: "Eggs", amount: 3, unit: null, recipeId: 1 },
        ],
      })
    );
    await page.route(/\/api\/recipes\/\d+\/steps$/, (route) =>
      route.fulfill({
        json: [
          { id: 1, text: "Boil pasta until al dente.", order: 1, recipeId: 1 },
          { id: 2, text: "Mix eggs with cheese and toss with hot pasta.", order: 2, recipeId: 1 },
        ],
      })
    );
    await page.goto("/recipes/1?edit=true");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("recipe-detail-edit-mode.png", screenshotOptions);
  });
});

// ---------------------------------------------------------------------------
// Recipe pages at desktop width
//
// The rest of the visual suite runs on the phone viewport (Pixel 5), where the
// recipe layouts are a single column and unchanged.  The detail page's
// ingredients/steps split and the list's fourth card column only kick in from
// lg (1024 px) up, so they need their own wider viewport to be covered at all.
// ---------------------------------------------------------------------------

const mockRecipeIngredients = [
  { id: 1, recipeId: 1, name: "Spaghetti", amount: 200, unit: "g", sortOrder: 0 },
  { id: 2, recipeId: 1, name: "Eggs", amount: 3, unit: null, sortOrder: 1 },
  { id: 3, recipeId: 1, name: "Pecorino Romano", amount: 50, unit: "g", sortOrder: 2 },
  { id: 4, recipeId: 1, name: "Guanciale", amount: 100, unit: "g", sortOrder: 3 },
];

const mockRecipeSteps = [
  { id: 1, recipeId: 1, text: "Boil the pasta until al dente.", order: 1 },
  { id: 2, recipeId: 1, text: "Fry the guanciale until crisp.", order: 2 },
  { id: 3, recipeId: 1, text: "Mix the eggs with the grated cheese.", order: 3 },
  { id: 4, recipeId: 1, text: "Toss everything off the heat so the egg does not scramble.", order: 4 },
];

const mockRecipeDetailFull = {
  ...mockRecipeDetail,
  link: "https://example.com/carbonara",
  ingredients: mockRecipeIngredients,
  steps: mockRecipeSteps,
  images: [],
  tags: [{ id: 1, recipeId: 1, name: "italian" }],
};

/** Enough recipes to fill more than one row of the lg 4-column grid. */
const mockManyRecipes = [
  "Pasta Carbonara",
  "Chicken Stir Fry",
  "Beef Tacos",
  "Tomato Soup",
  "Mushroom Risotto",
  "Lentil Curry",
].map((name, i) => ({
  id: i + 1,
  name,
  createdOn: "2024-01-01T00:00:00Z",
  modifiedOn: null,
}));

test.describe("Visual Snapshots - Recipes (desktop)", () => {
  test.use({
    viewport: { width: 1280, height: 1000 },
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  });

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_DATE);
    await setupApiMocks(page);
    // Aggregate detail endpoint used by the read-only view.  setupApiMocks'
    // generic /api/recipes/\d+/ mock answers [], so this must be registered
    // afterwards to win on LIFO priority.
    await page.route(/\/api\/recipes\/\d+\/details$/, (route) =>
      route.fulfill({ json: mockRecipeDetailFull })
    );
  });

  test("recipe detail page - desktop", async ({ page }) => {
    await page.goto("/recipes/1");
    await page.waitForLoadState("networkidle");
    // Assert the two sections rendered before screenshotting: a stale baseline
    // would otherwise pass quietly if the data mock broke.
    await expect(page.getByRole("heading", { name: "Ingredients" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Steps" })).toBeVisible();
    await expect(page).toHaveScreenshot("recipe-detail-desktop.png", screenshotOptions);
  });

  test("recipe detail page - edit mode, desktop", async ({ page }) => {
    await page.route(/\/api\/recipes\/\d+\/ingredients$/, (route) =>
      route.fulfill({ json: mockRecipeIngredients })
    );
    await page.route(/\/api\/recipes\/\d+\/steps$/, (route) =>
      route.fulfill({ json: mockRecipeSteps })
    );
    await page.goto("/recipes/1?edit=true");
    await page.waitForLoadState("networkidle");
    // Both lists rendered (the ingredient rows and the add form share the
    // "Ingredient name" placeholder, hence .first()).
    await expect(
      page.getByRole("textbox", { name: "Ingredient name" }).first()
    ).toHaveValue("Spaghetti");
    await expect(page.getByPlaceholder("Step description...")).toBeVisible();
    await expect(page).toHaveScreenshot(
      "recipe-detail-edit-mode-desktop.png",
      screenshotOptions
    );
  });

  test("recipes list - desktop", async ({ page }) => {
    // Scoped to the collection route so setupApiMocks' /api/recipes/tags and
    // per-recipe mocks keep winning for everything else.
    await page.route(/\/api\/recipes(\?|$)/, (route) =>
      route.fulfill({ json: mockManyRecipes })
    );
    await page.goto("/recipes");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Mushroom Risotto")).toBeVisible();
    await expect(page).toHaveScreenshot("recipes-desktop.png", screenshotOptions);
  });
});

// ---------------------------------------------------------------------------
// Shared Recipe Page (unauthenticated)
// ---------------------------------------------------------------------------

test.describe("Visual Snapshots - Shared Recipe Page", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_DATE);
    await page.route("**/api/households**", (route) =>
      route.fulfill({ json: [] })
    );
    await page.route("**/api/shared/recipes/**", (route) =>
      route.fulfill({ json: mockSharedRecipe })
    );
  });

  test("shared recipe - anonymous view", async ({ page }) => {
    await page.goto("/shared/recipe/abc123");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("shared-recipe-anonymous.png", screenshotOptions);
  });

  test("shared recipe - expired link", async ({ page }) => {
    await page.route("**/api/shared/recipes/**", (route) =>
      route.fulfill({ json: { ...mockSharedRecipe, isExpired: true } })
    );
    await page.goto("/shared/recipe/abc123");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("shared-recipe-expired.png", screenshotOptions);
  });

  test("shared recipe - not found", async ({ page }) => {
    await page.route("**/api/shared/recipes/**", (route) =>
      route.fulfill({ status: 404, json: {} })
    );
    await page.goto("/shared/recipe/notfound");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("shared-recipe-not-found.png", screenshotOptions);
  });

  test("shared recipe - targeted, not logged in (login prompt)", async ({ page }) => {
    await page.route("**/api/shared/recipes/**", (route) =>
      route.fulfill({
        json: { ...mockSharedRecipe, isTargeted: true, targetEmail: "friend@example.com" },
      })
    );
    await page.goto("/shared/recipe/abc123");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("shared-recipe-targeted-login-prompt.png", screenshotOptions);
  });
});

// ---------------------------------------------------------------------------
// Shared Recipe Page (authenticated — targeted share matching auth user)
// ---------------------------------------------------------------------------

test.describe("Visual Snapshots - Shared Recipe Page (Authenticated)", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_DATE);
    await setupApiMocks(page);
    await page.route("**/api/shared/recipes/**", (route) =>
      route.fulfill({
        json: {
          ...mockSharedRecipe,
          isTargeted: true,
          targetEmail: "admin@anything.local",
        },
      })
    );
  });

  test("shared recipe - targeted, logged in as target (clone section)", async ({ page }) => {
    await page.goto("/shared/recipe/abc123");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveScreenshot("shared-recipe-targeted-clone.png", screenshotOptions);
  });
});

// ---------------------------------------------------------------------------
// Onboarding tour + nav drawer
// ---------------------------------------------------------------------------

// Step titles in full-tour order for the mocked Owner + app-Admin user.
// Keep in sync with TOUR_STEPS in src/lib/tourSteps.ts.
const tourStepSnapshots: Array<{ id: string; title: string }> = [
  { id: "home", title: "Welcome to Anything" },
  { id: "lists", title: "Lists" },
  { id: "recipes", title: "Recipes" },
  { id: "food-plan", title: "Food Plan" },
  { id: "bills", title: "Bills" },
  { id: "households", title: "Households" },
  { id: "manage-household", title: "Manage your household" },
  { id: "owner", title: "Owner tools" },
  { id: "admin", title: "App administration" },
];

test.describe("Visual Snapshots - Onboarding Tour", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_DATE);
    await setupApiMocks(page);
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // The auth fixture marks the tour as seen, so it does not auto-open.
    await page.getByRole("button", { name: "Open menu" }).click();
  });

  test("nav drawer", async ({ page }) => {
    await expect(page.getByRole("button", { name: "Take the tour" })).toBeVisible();
    await expect(page.getByText("No renovation projects yet")).toBeVisible();
    // See navigation-drawer-open: a new nav row alone won't fail the pixel
    // comparison, so each entry the drawer must show is asserted directly.
    await expect(page.getByRole("dialog").getByRole("button", { name: "Notes" })).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Renovation" })).toBeVisible();
    await expect(page).toHaveScreenshot("nav-drawer.png", screenshotOptions);
  });

  test("onboarding tour - topic menu", async ({ page }) => {
    await page.getByRole("button", { name: "Take the tour" }).click();
    await expect(page.getByRole("dialog", { name: "Take a tour" })).toBeVisible();
    await expect(page).toHaveScreenshot("onboarding-tour-menu.png", screenshotOptions);
  });

  test("onboarding tour - every step", async ({ page }) => {
    await page.getByRole("button", { name: "Take the tour" }).click();
    await page.getByRole("button", { name: /Full tour/ }).click();

    for (const [index, step] of tourStepSnapshots.entries()) {
      await expect(page.getByRole("dialog", { name: step.title })).toBeVisible();
      await expect(page).toHaveScreenshot(
        `onboarding-tour-step-${step.id}.png`,
        screenshotOptions
      );
      if (index < tourStepSnapshots.length - 1) {
        await page.getByRole("button", { name: "Next" }).click();
      }
    }
  });
});


// ---------------------------------------------------------------------------
// Renovation
//
// One fixture set shared by every test: project "Ground floor refresh" with a
// kitchen (partly bought, one line over estimate) and a bedroom (not started).
// Figures follow RenovationCalculator: a room's quantities come from its
// dimensions, waste is added on top, and each line's estimate is quantity x
// unit price rounded to whole øre. Purchase allocations split each receipt by
// quantity x unit price, so the line actuals sum back to the receipts.
//
// Kitchen: estimate 102 183.94, actual 46 920.00, forecast 104 853.97
// Bedroom: estimate  13 330.24, actual      0.00, forecast  13 330.24
// Project: estimate 115 514.18, actual 46 920.00, forecast 118 184.21 (budget 200 000)
// ---------------------------------------------------------------------------

const renovationMaterials = [
  { id: 1, name: "Oak laminate 8 mm", category: "Flooring", unit: "m²", defaultPrice: 289, wastePercent: 10, packSize: 2.13, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 2, name: "Foam underlay 3 mm", category: "Flooring", unit: "m²", defaultPrice: 39, wastePercent: 5, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 3, name: "Wall paint, 2 coats", category: "Paint", unit: "m²", defaultPrice: 48, wastePercent: 0, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 4, name: "Ceiling paint", category: "Paint", unit: "m²", defaultPrice: 35, wastePercent: 0, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 5, name: "Oak skirting 12×58", category: "Trim", unit: "m", defaultPrice: 59, wastePercent: 10, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 6, name: "Kitchen cabinets, 8 units", category: "Fixtures", unit: "set", defaultPrice: 42000, wastePercent: 0, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 7, name: "Oak countertop 38 mm", category: "Fixtures", unit: "m", defaultPrice: 1950, wastePercent: 0, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 8, name: "Wall tiles 10×20", category: "Tiles", unit: "m²", defaultPrice: 420, wastePercent: 0, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 9, name: "Oven, hob, fridge, dishwasher", category: "Fixtures", unit: "set", defaultPrice: 24000, wastePercent: 0, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 10, name: "Electrician, kitchen", category: "Labour", unit: "job", defaultPrice: 12000, wastePercent: 0, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 11, name: "Plumber, kitchen", category: "Labour", unit: "job", defaultPrice: 8500, wastePercent: 0, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 12, name: "Electrician, sockets and lights", category: "Labour", unit: "job", defaultPrice: 6500, wastePercent: 0, packSize: null, productUrl: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
  { id: 13, name: "Vinyl click plank 4 mm", category: "Flooring", unit: "m²", defaultPrice: 265, wastePercent: 10, packSize: null, productUrl: "https://example.com/products/vinyl-click-plank", createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
];

const renovationKitchenRoom = {
  id: 1,
  name: "Kitchen",
  roomType: "kitchen",
  sortOrder: 0,
  length: 4.2,
  width: 3,
  height: 2.5,
  doors: 1,
  windows: 1,
  floorArea: 12.6,
  wallArea: 32.61,
  perimeter: 13.5,
  estimate: 102183.94,
  actual: 46920,
  forecast: 104853.97,
  lines: [
    { id: 1, roomId: 1, sortOrder: 0, label: "Floor", group: "Surfaces", basis: "Floor", description: "Oak laminate 8 mm", materialId: 1, unit: "m²", unitPrice: 289, wastePercent: 10, fixedQuantity: null, isComplete: false, requiredQuantity: 13.86, purchasedQuantity: 6, remainingQuantity: 7.86, estimate: 4005.54, actual: 1839.7, forecast: 4111.24, status: "Partial" },
    { id: 2, roomId: 1, sortOrder: 1, label: "Underlay", group: "Surfaces", basis: "Floor", description: "Foam underlay 3 mm", materialId: 2, unit: "m²", unitPrice: 39, wastePercent: 5, fixedQuantity: null, isComplete: true, requiredQuantity: 13.23, purchasedQuantity: 13.23, remainingQuantity: 0, estimate: 515.97, actual: 520, forecast: 520, status: "Complete" },
    { id: 3, roomId: 1, sortOrder: 2, label: "Walls", group: "Surfaces", basis: "Wall", description: "Wall paint, 2 coats", materialId: 3, unit: "m²", unitPrice: 48, wastePercent: 0, fixedQuantity: null, isComplete: false, requiredQuantity: 32.61, purchasedQuantity: 0, remainingQuantity: 32.61, estimate: 1565.28, actual: 0, forecast: 1565.28, status: "NotStarted" },
    { id: 4, roomId: 1, sortOrder: 3, label: "Ceiling", group: "Surfaces", basis: "Ceiling", description: "Ceiling paint", materialId: 4, unit: "m²", unitPrice: 35, wastePercent: 0, fixedQuantity: null, isComplete: false, requiredQuantity: 12.6, purchasedQuantity: 0, remainingQuantity: 12.6, estimate: 441, actual: 0, forecast: 441, status: "NotStarted" },
    { id: 5, roomId: 1, sortOrder: 4, label: "Skirting", group: "Surfaces", basis: "Perimeter", description: "Oak skirting 12×58", materialId: 5, unit: "m", unitPrice: 59, wastePercent: 10, fixedQuantity: null, isComplete: false, requiredQuantity: 14.85, purchasedQuantity: 0, remainingQuantity: 14.85, estimate: 876.15, actual: 0, forecast: 876.15, status: "NotStarted" },
    { id: 6, roomId: 1, sortOrder: 5, label: "Cabinets", group: "Fixtures", basis: "Fixed", description: "Kitchen cabinets, 8 units", materialId: 6, unit: "set", unitPrice: 42000, wastePercent: 0, fixedQuantity: 1, isComplete: true, requiredQuantity: 1, purchasedQuantity: 1, remainingQuantity: 0, estimate: 42000, actual: 44560.3, forecast: 44560.3, status: "Complete" },
    { id: 7, roomId: 1, sortOrder: 6, label: "Countertop", group: "Fixtures", basis: "Fixed", description: "Oak countertop 38 mm", materialId: 7, unit: "m", unitPrice: 1950, wastePercent: 0, fixedQuantity: 3.6, isComplete: false, requiredQuantity: 3.6, purchasedQuantity: 0, remainingQuantity: 3.6, estimate: 7020, actual: 0, forecast: 7020, status: "NotStarted" },
    { id: 8, roomId: 1, sortOrder: 7, label: "Backsplash", group: "Fixtures", basis: "Fixed", description: "Wall tiles 10×20", materialId: 8, unit: "m²", unitPrice: 420, wastePercent: 0, fixedQuantity: 3, isComplete: false, requiredQuantity: 3, purchasedQuantity: 0, remainingQuantity: 3, estimate: 1260, actual: 0, forecast: 1260, status: "NotStarted" },
    { id: 9, roomId: 1, sortOrder: 8, label: "Appliances", group: "Fixtures", basis: "Fixed", description: "Oven, hob, fridge, dishwasher", materialId: 9, unit: "set", unitPrice: 24000, wastePercent: 0, fixedQuantity: 1, isComplete: false, requiredQuantity: 1, purchasedQuantity: 0, remainingQuantity: 1, estimate: 24000, actual: 0, forecast: 24000, status: "NotStarted" },
    { id: 10, roomId: 1, sortOrder: 9, label: "Electrician", group: "Labour", basis: "Fixed", description: "Electrician, kitchen", materialId: 10, unit: "job", unitPrice: 12000, wastePercent: 0, fixedQuantity: 1, isComplete: false, requiredQuantity: 1, purchasedQuantity: 0, remainingQuantity: 1, estimate: 12000, actual: 0, forecast: 12000, status: "NotStarted" },
    { id: 11, roomId: 1, sortOrder: 10, label: "Plumber", group: "Labour", basis: "Fixed", description: "Plumber, kitchen", materialId: 11, unit: "job", unitPrice: 8500, wastePercent: 0, fixedQuantity: 1, isComplete: false, requiredQuantity: 1, purchasedQuantity: 0, remainingQuantity: 1, estimate: 8500, actual: 0, forecast: 8500, status: "NotStarted" },
  ],
};

const renovationBedroomRoom = {
  id: 2,
  name: "Bedroom",
  roomType: "bedroom",
  sortOrder: 1,
  length: 3.6,
  width: 3.2,
  height: 2.5,
  doors: 1,
  windows: 1,
  floorArea: 11.52,
  wallArea: 30.61,
  perimeter: 12.7,
  estimate: 13330.24,
  actual: 0,
  forecast: 13330.24,
  lines: [
    { id: 12, roomId: 2, sortOrder: 0, label: "Floor", group: "Surfaces", basis: "Floor", description: "Oak laminate 8 mm", materialId: 1, unit: "m²", unitPrice: 289, wastePercent: 10, fixedQuantity: null, isComplete: false, requiredQuantity: 12.67, purchasedQuantity: 0, remainingQuantity: 12.67, estimate: 3661.63, actual: 0, forecast: 3661.63, status: "NotStarted" },
    { id: 13, roomId: 2, sortOrder: 1, label: "Underlay", group: "Surfaces", basis: "Floor", description: "Foam underlay 3 mm", materialId: 2, unit: "m²", unitPrice: 39, wastePercent: 5, fixedQuantity: null, isComplete: false, requiredQuantity: 12.1, purchasedQuantity: 0, remainingQuantity: 12.1, estimate: 471.9, actual: 0, forecast: 471.9, status: "NotStarted" },
    { id: 14, roomId: 2, sortOrder: 2, label: "Walls", group: "Surfaces", basis: "Wall", description: "Wall paint, 2 coats", materialId: 3, unit: "m²", unitPrice: 48, wastePercent: 0, fixedQuantity: null, isComplete: false, requiredQuantity: 30.61, purchasedQuantity: 0, remainingQuantity: 30.61, estimate: 1469.28, actual: 0, forecast: 1469.28, status: "NotStarted" },
    { id: 15, roomId: 2, sortOrder: 3, label: "Ceiling", group: "Surfaces", basis: "Ceiling", description: "Ceiling paint", materialId: 4, unit: "m²", unitPrice: 35, wastePercent: 0, fixedQuantity: null, isComplete: false, requiredQuantity: 11.52, purchasedQuantity: 0, remainingQuantity: 11.52, estimate: 403.2, actual: 0, forecast: 403.2, status: "NotStarted" },
    { id: 16, roomId: 2, sortOrder: 4, label: "Skirting", group: "Surfaces", basis: "Perimeter", description: "Oak skirting 12×58", materialId: 5, unit: "m", unitPrice: 59, wastePercent: 10, fixedQuantity: null, isComplete: false, requiredQuantity: 13.97, purchasedQuantity: 0, remainingQuantity: 13.97, estimate: 824.23, actual: 0, forecast: 824.23, status: "NotStarted" },
    { id: 17, roomId: 2, sortOrder: 5, label: "Electrician", group: "Labour", basis: "Fixed", description: "Electrician, sockets and lights", materialId: 12, unit: "job", unitPrice: 6500, wastePercent: 0, fixedQuantity: 1, isComplete: false, requiredQuantity: 1, purchasedQuantity: 0, remainingQuantity: 1, estimate: 6500, actual: 0, forecast: 6500, status: "NotStarted" },
  ],
};

const renovationProject = {
  id: 1,
  name: "Ground floor refresh",
  budget: 200000,
  estimate: 115514.18,
  actual: 46920,
  forecast: 118184.21,
  notes: null,
  createdOn: "2025-01-01T00:00:00Z",
  modifiedOn: null,
  rooms: [renovationKitchenRoom, renovationBedroomRoom],
};

const renovationProjectSummaries = [
  { id: 1, name: "Ground floor refresh", budget: 200000, estimate: 115514.18, actual: 46920, forecast: 118184.21, roomCount: 2, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null },
];

const renovationPurchases = [
  {
    id: 1,
    purchasedOn: "2025-01-10",
    vendor: "Timber & Tile Co",
    vendorId: 1,
    totalAmount: 46400,
    notes: null,
    createdOn: "2025-01-10T09:00:00Z",
    lines: [
      { lineId: 1, roomId: 1, roomName: "Kitchen", lineLabel: "Floor", quantity: 6, unit: "m²", amount: 1839.7, description: null, inventoryItemId: null },
      { lineId: 6, roomId: 1, roomName: "Kitchen", lineLabel: "Cabinets", quantity: 1, unit: "set", amount: 44560.3, description: null, inventoryItemId: 41 },
    ],
  },
  {
    id: 2,
    purchasedOn: "2025-01-12",
    vendor: "Brightside Hardware",
    vendorId: 2,
    totalAmount: 520,
    notes: null,
    createdOn: "2025-01-12T16:30:00Z",
    lines: [
      { lineId: 2, roomId: 1, roomName: "Kitchen", lineLabel: "Underlay", quantity: 13.23, unit: "m²", amount: 520, description: null, inventoryItemId: null },
    ],
  },
];

const renovationVendors = [
  { id: 1, name: "Timber & Tile Co", website: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
  { id: 2, name: "Brightside Hardware", website: null, createdOn: "2025-01-01T00:00:00Z", modifiedOn: null, deletedOn: null },
];

// Mirrors RenovationRoomTemplates.cs: the kitchen starts with every line on,
// the bedroom leaves the door and the electrician off.
const renovationRoomTemplates = [
  {
    label: "Kitchen",
    roomType: "kitchen",
    length: 4.2,
    width: 3,
    height: 2.5,
    doors: 1,
    windows: 1,
    lines: [
      { key: "floor", label: "Floor", group: "Surfaces", materialName: "Oak laminate 8 mm", category: "Flooring", basis: "Floor", unit: "m²", defaultPrice: 289, wastePercent: 10, fixedQuantity: null, enabledByDefault: true },
      { key: "underlay", label: "Underlay", group: "Surfaces", materialName: "Foam underlay 3 mm", category: "Flooring", basis: "Floor", unit: "m²", defaultPrice: 39, wastePercent: 5, fixedQuantity: null, enabledByDefault: true },
      { key: "walls", label: "Walls", group: "Surfaces", materialName: "Wall paint, 2 coats", category: "Paint", basis: "Wall", unit: "m²", defaultPrice: 48, wastePercent: 0, fixedQuantity: null, enabledByDefault: true },
      { key: "ceiling", label: "Ceiling", group: "Surfaces", materialName: "Ceiling paint", category: "Paint", basis: "Ceiling", unit: "m²", defaultPrice: 35, wastePercent: 0, fixedQuantity: null, enabledByDefault: true },
      { key: "skirting", label: "Skirting", group: "Surfaces", materialName: "Oak skirting 12×58", category: "Trim", basis: "Perimeter", unit: "m", defaultPrice: 59, wastePercent: 10, fixedQuantity: null, enabledByDefault: true },
      { key: "cabinets", label: "Cabinets", group: "Fixtures", materialName: "Kitchen cabinets, 8 units", category: "Fixtures", basis: "Fixed", unit: "set", defaultPrice: 42000, wastePercent: 0, fixedQuantity: 1, enabledByDefault: true },
      { key: "countertop", label: "Countertop", group: "Fixtures", materialName: "Oak countertop 38 mm", category: "Fixtures", basis: "Fixed", unit: "m", defaultPrice: 1950, wastePercent: 0, fixedQuantity: 3.6, enabledByDefault: true },
      { key: "backsplash", label: "Backsplash", group: "Fixtures", materialName: "Wall tiles 10×20", category: "Tiles", basis: "Fixed", unit: "m²", defaultPrice: 420, wastePercent: 0, fixedQuantity: 3, enabledByDefault: true },
      { key: "appliances", label: "Appliances", group: "Fixtures", materialName: "Oven, hob, fridge, dishwasher", category: "Fixtures", basis: "Fixed", unit: "set", defaultPrice: 24000, wastePercent: 0, fixedQuantity: 1, enabledByDefault: true },
      { key: "electrician", label: "Electrician", group: "Labour", materialName: "Electrician, kitchen", category: "Labour", basis: "Fixed", unit: "job", defaultPrice: 12000, wastePercent: 0, fixedQuantity: 1, enabledByDefault: true },
      { key: "plumber", label: "Plumber", group: "Labour", materialName: "Plumber, kitchen", category: "Labour", basis: "Fixed", unit: "job", defaultPrice: 8500, wastePercent: 0, fixedQuantity: 1, enabledByDefault: true },
    ],
  },
  {
    label: "Bedroom",
    roomType: "bedroom",
    length: 3.6,
    width: 3.2,
    height: 2.5,
    doors: 1,
    windows: 1,
    lines: [
      { key: "floor", label: "Floor", group: "Surfaces", materialName: "Oak laminate 8 mm", category: "Flooring", basis: "Floor", unit: "m²", defaultPrice: 289, wastePercent: 10, fixedQuantity: null, enabledByDefault: true },
      { key: "underlay", label: "Underlay", group: "Surfaces", materialName: "Foam underlay 3 mm", category: "Flooring", basis: "Floor", unit: "m²", defaultPrice: 39, wastePercent: 5, fixedQuantity: null, enabledByDefault: true },
      { key: "walls", label: "Walls", group: "Surfaces", materialName: "Wall paint, 2 coats", category: "Paint", basis: "Wall", unit: "m²", defaultPrice: 48, wastePercent: 0, fixedQuantity: null, enabledByDefault: true },
      { key: "ceiling", label: "Ceiling", group: "Surfaces", materialName: "Ceiling paint", category: "Paint", basis: "Ceiling", unit: "m²", defaultPrice: 35, wastePercent: 0, fixedQuantity: null, enabledByDefault: true },
      { key: "skirting", label: "Skirting", group: "Surfaces", materialName: "Oak skirting 12×58", category: "Trim", basis: "Perimeter", unit: "m", defaultPrice: 59, wastePercent: 10, fixedQuantity: null, enabledByDefault: true },
      { key: "doors", label: "Doors", group: "Fixtures", materialName: "Interior door with frame", category: "Fixtures", basis: "Doors", unit: "pcs", defaultPrice: 2400, wastePercent: 0, fixedQuantity: null, enabledByDefault: false },
      { key: "electrician", label: "Electrician", group: "Labour", materialName: "Electrician, sockets and lights", category: "Labour", basis: "Fixed", unit: "job", defaultPrice: 6500, wastePercent: 0, fixedQuantity: 1, enabledByDefault: false },
    ],
  },
];

// Built-in Bathroom template, customised so the templates page offers
// "Reset to default". Only the templates tests use it.
const renovationBathroomTemplate = {
  label: "Bathroom",
  roomType: "bathroom",
  isBuiltIn: true,
  isCustomised: true,
  length: 2.4,
  width: 2,
  height: 2.5,
  doors: 1,
  windows: 1,
  lines: [
    { key: "floor", label: "Floor", group: "Surfaces", materialName: "Wall tiles 10×20", category: "Tiles", basis: "Floor", unit: "m²", defaultPrice: 420, wastePercent: 10, fixedQuantity: null, enabledByDefault: true },
    { key: "walls", label: "Walls", group: "Surfaces", materialName: "Wall paint, 2 coats", category: "Paint", basis: "Wall", unit: "m²", defaultPrice: 48, wastePercent: 0, fixedQuantity: null, enabledByDefault: true },
    { key: "ceiling", label: "Ceiling", group: "Surfaces", materialName: "Ceiling paint", category: "Paint", basis: "Ceiling", unit: "m²", defaultPrice: 35, wastePercent: 0, fixedQuantity: null, enabledByDefault: true },
    { key: "plumber", label: "Plumber", group: "Labour", materialName: "Plumber, kitchen", category: "Labour", basis: "Fixed", unit: "job", defaultPrice: 8500, wastePercent: 0, fixedQuantity: 1, enabledByDefault: true },
  ],
};

// The templates page's view of the built-in set: every template is built in,
// and the bathroom is the one the household has customised.
function templatesPageFixtures() {
  return [
    ...renovationRoomTemplates.map((template) => ({ ...template, isBuiltIn: true, isCustomised: false })),
    renovationBathroomTemplate,
  ];
}

/** Makes the signed-in user this role in household 1 (Owner by default). */
async function setHouseholdRole(page: Page, role: string) {
  await page.route("**/api/households**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: [{ id: 1, name: "Smith Family", createdOn: "2024-01-01T00:00:00Z", role }] });
    } else {
      route.continue();
    }
  });
}

/**
 * Renovation API mocks. Registered after setupApiMocks, and the more specific
 * patterns come last so they win (LIFO). Tests that need a different state
 * register their own route after calling this.
 */
async function setupRenovationMocks(page: Page) {
  await page.route(/\/api\/renovation-projects\/?(\?.*)?$/, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: renovationProjectSummaries });
    } else {
      route.continue();
    }
  });
  await page.route(/\/api\/renovation-projects\/1\/purchases(\?.*)?$/, (route) =>
    route.fulfill({ json: renovationPurchases })
  );
  // Receipts default to none; the receipts test overrides one purchase's list.
  await page.route(/\/api\/renovation-projects\/1\/purchases\/\d+\/attachments(\?.*)?$/, (route) =>
    route.fulfill({ json: [] })
  );
  await page.route(/\/api\/renovation-projects\/1(\?.*)?$/, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: renovationProject });
    } else {
      route.continue();
    }
  });
  await page.route(/\/api\/renovation-materials\/?(\?.*)?$/, (route) =>
    route.fulfill({ json: renovationMaterials })
  );
  await page.route(/\/api\/renovation-room-templates\/?(\?.*)?$/, (route) =>
    route.fulfill({ json: renovationRoomTemplates })
  );
  await page.route(/\/api\/vendors\/?(\?.*)?$/, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({ json: renovationVendors });
    } else {
      route.continue();
    }
  });
}

test.describe("Renovation", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_DATE);
    await setupApiMocks(page);
    await setupRenovationMocks(page);
  });

  // ---- Projects list ----

  test("renovation - projects list loaded", async ({ page }) => {
    await page.goto("/renovation");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Ground floor refresh")).toBeVisible();
    await expect(page.getByText("of 200.000 kr. budget")).toBeVisible();
    await expect(page.getByRole("link", { name: "Room templates" })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-projects.png", screenshotOptions);
  });

  test("renovation - projects empty state", async ({ page }) => {
    await page.route(/\/api\/renovation-projects\/?(\?.*)?$/, (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({ json: [] });
      } else {
        route.continue();
      }
    });
    await page.goto("/renovation");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("No renovation projects yet")).toBeVisible();
    await expect(page.getByRole("link", { name: "Room templates" })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-projects-empty.png", screenshotOptions);
  });

  // ---- Project overview ----

  test("renovation - project overview on track", async ({ page }) => {
    await page.goto("/renovation/1");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("On track", { exact: true })).toBeVisible();
    await expect(page.getByText("Kitchen", { exact: true })).toBeVisible();
    await expect(page.getByText("of 200.000 kr. budget · 81.816 kr. headroom")).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-project-on-track.png", screenshotOptions);
  });

  test("renovation - project overview over budget", async ({ page }) => {
    // Same spend and forecast, a budget below the 118 184 kr forecast.
    await page.route(/\/api\/renovation-projects\/1(\?.*)?$/, (route) =>
      route.fulfill({ json: { ...renovationProject, budget: 110000 } })
    );
    await page.goto("/renovation/1");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Over budget", { exact: true })).toBeVisible();
    await expect(page.getByText("of 110.000 kr. budget · 8.184 kr. over")).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-project-over-budget.png", screenshotOptions);
  });

  test("renovation - project load error", async ({ page }) => {
    await page.route(/\/api\/renovation-projects\/1(\?.*)?$/, (route) =>
      route.fulfill({ status: 500, json: { error: "Internal Server Error" } })
    );
    await page.goto("/renovation/1");
    await expect(page.getByText("Couldn't load this project")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-project-load-error.png", screenshotOptions);
  });

  // ---- Add room wizard ----

  test("renovation - add room wizard, room type with kitchen picked", async ({ page }) => {
    await page.goto("/renovation/1/rooms/new");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("What kind of room?")).toBeVisible();
    await page.getByRole("button", { name: /^Kitchen/ }).click();
    await expect(page.getByRole("button", { name: /^Kitchen/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("Room name")).toHaveValue("Kitchen");
    await expect(page.getByRole("link", { name: "Edit room templates" })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-room-wizard-type.png", screenshotOptions);
  });

  test("renovation - add room wizard, size and measurements", async ({ page }) => {
    await page.goto("/renovation/1/rooms/new");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /^Kitchen/ }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("How big is it?")).toBeVisible();
    await expect(page.getByLabel("Length (m)")).toHaveValue("4.2");
    await expect(page.getByText("12,6 m²").first()).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-room-wizard-size.png", screenshotOptions);
  });

  test("renovation - add room wizard, scope with a line unticked", async ({ page }) => {
    await page.goto("/renovation/1/rooms/new");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /^Kitchen/ }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("What are you doing?")).toBeVisible();
    await page.getByRole("checkbox", { name: /Appliances/ }).uncheck();
    await expect(page.getByRole("checkbox", { name: /Appliances/ })).not.toBeChecked();
    // Kitchen estimate 102 183.94 less the unticked appliances (24 000).
    await expect(page.getByText("78.184 kr.", { exact: true })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-room-wizard-scope.png", screenshotOptions);
  });

  // ---- Room budget ----

  test("renovation - kitchen room budget", async ({ page }) => {
    await page.goto("/renovation/1/rooms/1");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Budget lines (11)")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Floor/ })).toBeVisible();
    await expect(page.getByText("102.184 kr.", { exact: true })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-room-kitchen.png", screenshotOptions);
  });

  test("renovation - room change material dialog", async ({ page }) => {
    await page.goto("/renovation/1/rooms/1");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /^Floor/ }).click();
    await expect(page.getByRole("button", { name: "Change material" })).toBeVisible();
    await page.getByRole("button", { name: "Change material" }).click();
    await expect(page.getByRole("dialog", { name: "Change material" })).toBeVisible();
    await page.getByRole("radio", { name: /Vinyl click plank/ }).check();
    await expect(page.getByRole("button", { name: "Use Vinyl click plank 4 mm" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Change material" }).getByText("289 kr./m²", { exact: true })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-room-change-material.png", screenshotOptions);
  });

  // ---- Materials library ----

  test("renovation - materials library", async ({ page }) => {
    await page.goto("/renovation/materials");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Oak laminate 8 mm", { exact: true })).toBeVisible();
    await expect(page.getByText("289 kr./m²", { exact: true })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-materials.png", screenshotOptions);
  });

  // ---- Shopping ----

  test("renovation - shopping with a group selected", async ({ page }) => {
    await page.goto("/renovation/1/shopping");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Still to buy, all rooms")).toBeVisible();
    await page.getByRole("checkbox", { name: /Oak laminate 8 mm/ }).check();
    await expect(page.getByText("1 material · 2 lines in 2 rooms")).toBeVisible();
    await expect(page.getByText("Estimated 5.933 kr.")).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-shopping-selected.png", screenshotOptions);
  });

  test("renovation - record purchase with a partial quantity", async ({ page }) => {
    await page.goto("/renovation/1/shopping");
    await page.waitForLoadState("networkidle");
    await page.getByRole("checkbox", { name: /Oak laminate 8 mm/ }).check();
    await page.getByRole("button", { name: "Record purchase" }).click();
    await expect(page.getByRole("dialog", { name: "Record purchase" })).toBeVisible();
    // The dialog defaults the date to today; pin it so the screenshot is stable.
    await page.getByLabel("Date", { exact: true }).fill("2025-01-15");
    await page.getByLabel("Quantity bought for Floor in Kitchen").fill("5");
    await page.getByLabel("Total paid (kr)").fill("5200");
    await expect(page.getByText("Partial · 2,9 m² still to buy")).toBeVisible();
    // Multi-room materials get one "total bought" field that follows the per-room quantities.
    await expect(page.getByLabel("Total bought of Oak laminate 8 mm")).toBeVisible();
    // The footer is pinned below the scrolling lines; the total is on the save button.
    await expect(page.getByRole("button", { name: /Save purchase · 5\.200\s*kr\./ })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-shopping-record-purchase.png", screenshotOptions);
  });

  test("renovation - purchase history expanded", async ({ page }) => {
    await page.goto("/renovation/1/shopping");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /Timber & Tile Co/ }).click();
    await expect(page.getByRole("button", { name: "Add to inventory" })).toBeVisible();
    await expect(page.getByRole("link", { name: "In inventory" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Timber & Tile Co/ })).toContainText("46.400");
    await expect(page.getByText("No receipts attached yet.")).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-shopping-history.png", screenshotOptions);
  });

  test("renovation - purchase with a receipt expanded", async ({ page }) => {
    await page.route(/\/api\/renovation-projects\/1\/purchases(\?.*)?$/, (route) =>
      route.fulfill({ json: [{ ...renovationPurchases[0], attachmentCount: 1 }, renovationPurchases[1]] })
    );
    await page.route(/\/api\/renovation-projects\/1\/purchases\/1\/attachments(\?.*)?$/, (route) =>
      route.fulfill({
        json: [
          {
            id: 1,
            purchaseId: 1,
            name: "Timber & Tile receipt.pdf",
            contentType: "application/pdf",
            size: 183000,
            createdOn: "2025-01-10T09:05:00Z",
            modifiedOn: null,
            url: null,
            thumbnailUrl: null,
          },
        ],
      })
    );
    await page.goto("/renovation/1/shopping");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /Timber & Tile Co/ }).click();
    const receipts = page.getByRole("region", { name: "Receipts" });
    await expect(receipts.getByText("Timber & Tile receipt.pdf")).toBeVisible();
    await expect(page.getByRole("button", { name: /Timber & Tile Co/ })).toContainText("1 receipt");
    await expect(page).toHaveScreenshot("renovation-shopping-receipts.png", screenshotOptions);
  });

  // ---- Home ----

  test("renovation - home card shows the most recent project", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Renovation", exact: true })).toBeVisible();
    await expect(page.getByText("of 200.000 kr. budget")).toBeVisible();
    await expect(page.getByText("On track", { exact: true })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-home-card-project.png", screenshotOptions);
  });

  test("renovation - home search finds a project", async ({ page }) => {
    await page.route("**/api/home/card-preferences**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: [
            { cardKey: "search", sortOrder: 0, isVisible: true },
            { cardKey: "foodplan", sortOrder: 1, isVisible: true },
          ],
        });
      } else {
        route.fulfill({ status: 204, body: "" });
      }
    });
    await page.route("**/api/search**", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          json: [
            { entityType: "RenovationProject", entityId: 1, title: "Ground floor refresh", snippet: "Kitchen and bedroom" },
          ],
        });
      } else {
        route.continue();
      }
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Search everything").fill("ground");
    await expect(page.getByText("Kitchen and bedroom")).toBeVisible();
    // A navigable result renders as an enabled button (a non-navigable one is disabled).
    await expect(page.getByRole("button", { name: /Ground floor refresh/ })).toBeEnabled();
    await expect(page).toHaveScreenshot("renovation-home-search-result.png", screenshotOptions);
  });

  // ---- Room templates ----

  test("renovation - room templates as a manager, bathroom selected", async ({ page }) => {
    await setHouseholdRole(page, "Owner");
    await page.route(/\/api\/renovation-room-templates\/?(\?.*)?$/, (route) =>
      route.fulfill({ json: templatesPageFixtures() })
    );
    await page.goto("/renovation/templates");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /^Bathroom/ }).click();
    await expect(page.getByRole("button", { name: /^Bathroom/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Save template" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reset to default" })).toBeVisible();
    await expect(page.getByRole("button", { name: "New room type" })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-templates-bathroom.png", screenshotOptions);
  });

  test("renovation - room templates as a member is read-only", async ({ page }) => {
    await setHouseholdRole(page, "Member");
    await page.route(/\/api\/renovation-room-templates\/?(\?.*)?$/, (route) =>
      route.fulfill({ json: templatesPageFixtures() })
    );
    await page.goto("/renovation/templates");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /^Bathroom/ }).click();
    await expect(
      page.getByText("Only household owners and admins can change room templates.")
    ).toBeVisible();
    await expect(page.getByLabel("Room type name")).toBeDisabled();
    await expect(page.getByRole("button", { name: "New room type" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save template" })).toHaveCount(0);
    await expect(page).toHaveScreenshot("renovation-templates-member.png", screenshotOptions);
  });

  test("renovation - room templates, new room type dialog", async ({ page }) => {
    await setHouseholdRole(page, "Owner");
    await page.route(/\/api\/renovation-room-templates\/?(\?.*)?$/, (route) =>
      route.fulfill({ json: templatesPageFixtures() })
    );
    await page.goto("/renovation/templates");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "New room type" }).click();
    await expect(page.getByRole("dialog", { name: "New room type" })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-templates-new-room-type.png", screenshotOptions);
  });

  test("renovation - room templates load error", async ({ page }) => {
    await page.route(/\/api\/renovation-room-templates\/?(\?.*)?$/, (route) =>
      route.fulfill({ status: 500, json: { error: "Internal Server Error" } })
    );
    await page.goto("/renovation/templates");
    await expect(page.getByText("Couldn't load room templates")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page).toHaveScreenshot("renovation-templates-load-error.png", screenshotOptions);
  });
});
