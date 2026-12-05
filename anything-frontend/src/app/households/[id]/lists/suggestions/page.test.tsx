import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithClient } from "@/__tests__/utils/test-utils";
import SuggestionsPage from "./page";
import { toast } from "sonner";

const mockAllGet = jest.fn();
const mockChecklistsGet = jest.fn();
const mockDeleteFn = jest.fn();
const mockUpdatePut = jest.fn();
const mockCreatePost = jest.fn();
const mockByListDelete = jest.fn();
const mockTransferPost = jest.fn();
const mockItemById = jest.fn((id: number) => ({
  delete: (...args: unknown[]) => mockDeleteFn(id, ...args),
  put: (...args: unknown[]) => mockUpdatePut(id, ...args),
}));
const mockByShoppingListId = jest.fn((id: number) => ({
  delete: (...args: unknown[]) => mockByListDelete(id, ...args),
}));

jest.mock("@/lib/apiClient", () => ({
  apiClient: {
    api: {
      shoppingListRecommendations: {
        all: { get: (...args: unknown[]) => mockAllGet(...args) },
        post: (...args: unknown[]) => mockCreatePost(...args),
        byId: (id: number) => mockItemById(id),
        byList: { byShoppingListId: (id: number) => mockByShoppingListId(id) },
        transfer: { post: (...args: unknown[]) => mockTransferPost(...args) },
      },
      checklists: {
        get: (...args: unknown[]) => mockChecklistsGet(...args),
      },
    },
  },
}));

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useParams: () => ({ id: "1" }),
  usePathname: () => "/households/1/lists/suggestions",
  useSearchParams: () => new URLSearchParams(""),
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
  Toaster: () => null,
}));

const mockGetHouseholdRole = jest.fn();
jest.mock("@/context/HouseholdContext", () => ({
  useHouseholdContext: () => ({
    getHouseholdRole: mockGetHouseholdRole,
    isLoading: false,
    households: [],
    selectedHouseholdId: 1,
    setSelectedHouseholdId: jest.fn(),
    currentHouseholdRole: undefined,
  }),
}));

const adminUser = JSON.stringify({ email: "admin@test.com", name: "Admin", role: "Admin" });
const regularUser = JSON.stringify({ email: "user@test.com", name: "User", role: "User" });

describe("SuggestionsPage (household config)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockChecklistsGet.mockResolvedValue([
      { id: 7, name: "Groceries", type: 1 },
      { id: 8, name: "Hardware", type: 1 },
    ]);
    // Default: current user is a household manager (Owner).
    mockGetHouseholdRole.mockReturnValue("Owner");
  });

  describe("Access Control", () => {
    it("redirects non-manager users", async () => {
      localStorage.setItem("user", regularUser);
      localStorage.setItem("accessToken", "test-token");
      mockAllGet.mockResolvedValue([]);
      mockGetHouseholdRole.mockReturnValue("Member");

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => {
        expect(mockPush).toHaveBeenCalledWith("/");
      });
    });

    it("renders page for manager users", async () => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
      mockAllGet.mockResolvedValue([]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => {
        expect(screen.getByText("No suggestions yet.")).toBeInTheDocument();
      });
    });
  });

  describe("Empty States", () => {
    beforeEach(() => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
    });

    it("shows empty message by default", async () => {
      mockAllGet.mockResolvedValue([]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => {
        expect(screen.getByText("No suggestions yet.")).toBeInTheDocument();
      });
    });
  });

  describe("Displaying Suggestions", () => {
    beforeEach(() => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
    });

    it("shows suggestions", async () => {
      mockAllGet.mockResolvedValue([
        { id: 1, name: "Milk", preferredUnit: "L", categoryId: null, shoppingListId: 7 },
        { id: 2, name: "Bread", preferredUnit: null, categoryId: 5, shoppingListId: 7 },
      ]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => {
        expect(screen.getByText("Milk")).toBeInTheDocument();
        expect(screen.getByText("Bread")).toBeInTheDocument();
      });
    });

    it("shows each suggestion's list as a badge", async () => {
      mockAllGet.mockResolvedValue([
        { id: 1, name: "Milk", preferredUnit: null, categoryId: null, shoppingListId: 7 },
        { id: 2, name: "Nails", preferredUnit: null, categoryId: null, shoppingListId: 8 },
      ]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Milk")).toBeInTheDocument());
      const milkRow = screen.getByText("Milk").closest("li")!;
      await waitFor(() => expect(within(milkRow).getByText("Groceries")).toBeInTheDocument());
      const nailsRow = screen.getByText("Nails").closest("li")!;
      expect(within(nailsRow).getByText("Hardware")).toBeInTheDocument();
    });

    it("offers no category, uncategorized or duplicate controls", async () => {
      mockAllGet.mockResolvedValue([
        { id: 1, name: "Eggs", preferredUnit: null, categoryId: null, shoppingListId: 7 },
      ]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Eggs")).toBeInTheDocument());
      // Categorizing, import/export and merging duplicates are done over MCP now.
      expect(screen.queryByRole("img", { name: "Uncategorized" })).not.toBeInTheDocument();
      expect(screen.queryByRole("checkbox", { name: /Uncategorized only/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Review duplicate suggestions" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    });

    it("shows the hidden badge for recipe-seeded items not in suggestions", async () => {
      mockAllGet.mockResolvedValue([
        { id: 4, name: "Boneless chicken breasts", preferredUnit: null, categoryId: null, includeInSuggestions: false, shoppingListId: 7 },
      ]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => {
        expect(screen.getByText("From recipe · not suggested")).toBeInTheDocument();
      });
    });
  });

  describe("Filters", () => {
    beforeEach(() => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
    });

    it("scopes suggestions to a list when a list is selected", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([]);

      renderWithClient(<SuggestionsPage />);

      await screen.findByRole("option", { name: "Groceries" });
      await user.selectOptions(screen.getByLabelText("Filter by list"), "7");

      await waitFor(() => {
        expect(mockAllGet).toHaveBeenCalledWith({ queryParameters: { shoppingListId: 7 } });
      });
    });

    it("requests only hidden suggestions when the autocomplete filter is Hidden", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByLabelText("Filter by autocomplete visibility")).toBeInTheDocument());
      await user.selectOptions(screen.getByLabelText("Filter by autocomplete visibility"), "hidden");

      await waitFor(() => {
        expect(mockAllGet).toHaveBeenCalledWith({ queryParameters: { includeInSuggestions: false } });
      });
    });
  });

  describe("Clear list suggestions", () => {
    beforeEach(() => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
    });

    it("only enables the delete action once a specific list is selected", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([]);

      renderWithClient(<SuggestionsPage />);

      await screen.findByRole("option", { name: "Groceries" });
      // The action is always present (discoverable) but disabled until a list is chosen.
      const deleteButton = screen.getByRole("button", { name: "Delete all suggestions in this list" });
      expect(deleteButton).toBeDisabled();

      await user.selectOptions(screen.getByLabelText("Filter by list"), "7");

      await waitFor(() => expect(deleteButton).toBeEnabled());
    });

    it("clears a list's suggestions after confirming", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([]);
      mockByListDelete.mockResolvedValueOnce(undefined);

      renderWithClient(<SuggestionsPage />);

      await screen.findByRole("option", { name: "Groceries" });
      await user.selectOptions(screen.getByLabelText("Filter by list"), "7");

      await user.click(screen.getByRole("button", { name: "Delete all suggestions in this list" }));
      await user.click(screen.getByRole("button", { name: "Remove suggestions" }));

      await waitFor(() => {
        expect(mockByShoppingListId).toHaveBeenCalledWith(7);
        expect(mockByListDelete).toHaveBeenCalled();
      });
    });
  });

  describe("Delete Suggestion", () => {
    beforeEach(() => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
    });

    it("deletes a suggestion successfully", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([{ id: 1, name: "Butter", categoryId: null, shoppingListId: 7 }]);
      mockDeleteFn.mockResolvedValueOnce(undefined);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Butter")).toBeInTheDocument());
      await user.click(screen.getByRole("button", { name: "Delete suggestion" }));

      await waitFor(() => {
        expect(mockDeleteFn).toHaveBeenCalledWith(1);
      });
    });

    it("shows error toast when delete fails", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([{ id: 1, name: "Butter", categoryId: null, shoppingListId: 7 }]);
      mockDeleteFn.mockRejectedValueOnce(new Error("Server error"));

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Butter")).toBeInTheDocument());
      await user.click(screen.getByRole("button", { name: "Delete suggestion" }));

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith("Failed to delete suggestion.");
      });
    });
  });

  describe("Create Suggestion", () => {
    beforeEach(() => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
      mockAllGet.mockResolvedValue([]);
    });

    it("shows create form when clicking New", async () => {
      const user = userEvent.setup();
      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByRole("button", { name: "Create suggestion" })).toBeInTheDocument());
      await user.click(screen.getByRole("button", { name: "Create suggestion" }));

      expect(screen.getByPlaceholderText("Name")).toBeInTheDocument();
    });

    it("creates the suggestion on the first list by default", async () => {
      const user = userEvent.setup();
      mockCreatePost.mockResolvedValueOnce({ id: 10, name: "Cheese" });

      renderWithClient(<SuggestionsPage />);

      await screen.findByRole("option", { name: "Groceries" });
      await user.click(screen.getByRole("button", { name: "Create suggestion" }));
      await user.type(screen.getByPlaceholderText("Name"), "Cheese");
      await user.click(screen.getByRole("button", { name: "Save new suggestion" }));

      await waitFor(() => {
        expect(mockCreatePost).toHaveBeenCalledWith({ name: "Cheese", preferredUnit: null, shoppingListId: 7 });
      });
    });

    it("creates the suggestion on the list picked in the form", async () => {
      const user = userEvent.setup();
      mockCreatePost.mockResolvedValueOnce({ id: 12, name: "Glue" });

      renderWithClient(<SuggestionsPage />);

      await screen.findByRole("option", { name: "Hardware" });
      await user.click(screen.getByRole("button", { name: "Create suggestion" }));
      await user.type(screen.getByPlaceholderText("Name"), "Glue");
      await user.selectOptions(screen.getByLabelText("List for new suggestion"), "8");
      await user.click(screen.getByRole("button", { name: "Save new suggestion" }));

      await waitFor(() => {
        expect(mockCreatePost).toHaveBeenCalledWith({ name: "Glue", preferredUnit: null, shoppingListId: 8 });
      });
    });

    it("creates a list-specific suggestion when a list is selected", async () => {
      const user = userEvent.setup();
      mockCreatePost.mockResolvedValueOnce({ id: 11, name: "Screws" });

      renderWithClient(<SuggestionsPage />);

      await screen.findByRole("option", { name: "Hardware" });
      await user.selectOptions(screen.getByLabelText("Filter by list"), "8");
      await user.click(screen.getByRole("button", { name: "Create suggestion" }));
      await user.type(screen.getByPlaceholderText("Name"), "Screws");
      await user.click(screen.getByRole("button", { name: "Save new suggestion" }));

      await waitFor(() => {
        expect(mockCreatePost).toHaveBeenCalledWith({ name: "Screws", preferredUnit: null, shoppingListId: 8 });
      });
    });

    it("shows error toast when create fails", async () => {
      const user = userEvent.setup();
      mockCreatePost.mockRejectedValueOnce(new Error("Server error"));

      renderWithClient(<SuggestionsPage />);

      await screen.findByRole("option", { name: "Groceries" });
      await user.click(screen.getByRole("button", { name: "Create suggestion" }));
      await user.type(screen.getByPlaceholderText("Name"), "Cheese");
      await user.click(screen.getByRole("button", { name: "Save new suggestion" }));

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith("Failed to create suggestion.");
      });
    });

    it("hides create form on Cancel", async () => {
      const user = userEvent.setup();
      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByRole("button", { name: "Create suggestion" })).toBeInTheDocument());
      await user.click(screen.getByRole("button", { name: "Create suggestion" }));
      expect(screen.getByPlaceholderText("Name")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByPlaceholderText("Name")).not.toBeInTheDocument();
    });
  });

  describe("Edit Suggestion", () => {
    beforeEach(() => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
    });

    it("shows edit form when clicking edit button", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([{ id: 1, name: "Tomato", preferredUnit: "kg", categoryId: null, shoppingListId: 7 }]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Tomato")).toBeInTheDocument());
      await user.click(screen.getByRole("button", { name: "Edit suggestion" }));

      expect(screen.getByDisplayValue("Tomato")).toBeInTheDocument();
    });

    it("saves edit successfully, preserving the list", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([{ id: 1, name: "Tomato", preferredUnit: null, categoryId: null, shoppingListId: 7 }]);
      mockUpdatePut.mockResolvedValueOnce(undefined);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Tomato")).toBeInTheDocument());
      await user.click(screen.getByRole("button", { name: "Edit suggestion" }));

      const nameInput = screen.getByDisplayValue("Tomato");
      await user.clear(nameInput);
      await user.type(nameInput, "Cherry Tomato");
      await user.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => {
        expect(mockUpdatePut).toHaveBeenCalledWith(1, expect.objectContaining({ name: "Cherry Tomato", shoppingListId: 7 }));
      });
    });

    it("shows error toast when edit fails", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([{ id: 1, name: "Tomato", preferredUnit: null, categoryId: null, shoppingListId: 7 }]);
      mockUpdatePut.mockRejectedValueOnce(new Error("Server error"));

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Tomato")).toBeInTheDocument());
      await user.click(screen.getByRole("button", { name: "Edit suggestion" }));
      await user.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith("Failed to update suggestion.");
      });
    });

    it("promotes a hidden item into suggestions via the toggle", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([
        { id: 4, name: "Boneless chicken breasts", preferredUnit: null, categoryId: null, includeInSuggestions: false, shoppingListId: 7 },
      ]);
      mockUpdatePut.mockResolvedValueOnce(undefined);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Boneless chicken breasts")).toBeInTheDocument());
      await user.click(screen.getByRole("button", { name: "Edit suggestion" }));

      const toggle = screen.getByRole("checkbox", { name: /Show in autocomplete suggestions/ });
      expect(toggle).not.toBeChecked();
      await user.click(toggle);
      await user.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => {
        expect(mockUpdatePut).toHaveBeenCalledWith(4, expect.objectContaining({ includeInSuggestions: true }));
      });
    });

    it("cancels edit without saving", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([{ id: 1, name: "Tomato", preferredUnit: null, categoryId: null, shoppingListId: 7 }]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Tomato")).toBeInTheDocument());
      await user.click(screen.getByRole("button", { name: "Edit suggestion" }));
      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(mockUpdatePut).not.toHaveBeenCalled();
      expect(screen.getByText("Tomato")).toBeInTheDocument();
    });
  });

  describe("Search", () => {
    beforeEach(() => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
    });

    it("filters suggestions by search query", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([
        { id: 1, name: "Apple", categoryId: null, shoppingListId: 7 },
        { id: 2, name: "Banana", categoryId: null, shoppingListId: 7 },
        { id: 3, name: "Apricot", categoryId: null, shoppingListId: 7 },
      ]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Apple")).toBeInTheDocument());
      await user.type(screen.getByRole("textbox", { name: "Search suggestions" }), "ap");

      await waitFor(() => {
        expect(screen.getByText("Apple")).toBeInTheDocument();
        expect(screen.getByText("Apricot")).toBeInTheDocument();
        expect(screen.queryByText("Banana")).not.toBeInTheDocument();
      });
    });

    it("shows no-results message when search yields nothing", async () => {
      const user = userEvent.setup();
      mockAllGet.mockResolvedValue([{ id: 1, name: "Apple", categoryId: null, shoppingListId: 7 }]);

      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("Apple")).toBeInTheDocument());
      await user.type(screen.getByRole("textbox", { name: "Search suggestions" }), "xyz");

      await waitFor(() => {
        expect(screen.getByText("No suggestions match your search.")).toBeInTheDocument();
      });
    });
  });

  describe("Bulk list actions", () => {
    beforeEach(() => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
      mockAllGet.mockResolvedValue([]);
    });

    it("shows the bulk actions disabled with a hint when no list is selected", async () => {
      renderWithClient(<SuggestionsPage />);

      await waitFor(() => expect(screen.getByText("No suggestions yet.")).toBeInTheDocument());
      expect(
        screen.getByText(/Select a list above to move or delete/)
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Delete all suggestions in this list" })).toBeDisabled();
      expect(screen.getByRole("button", { name: /Move all suggestions in this list/ })).toBeDisabled();
    });

    it("moves a list's suggestions to another list and reports the counts", async () => {
      const user = userEvent.setup();
      mockTransferPost.mockResolvedValueOnce({ moved: 2, dropped: 1 });
      renderWithClient(<SuggestionsPage />);

      await screen.findByRole("option", { name: "Groceries" });
      await user.selectOptions(screen.getByLabelText("Filter by list"), "7");

      await user.click(screen.getByRole("button", { name: /Move all suggestions in this list/ }));
      // Destination defaults to the first other list.
      await user.click(screen.getByRole("button", { name: "Move suggestions" }));

      await waitFor(() => {
        expect(mockTransferPost).toHaveBeenCalledWith({ fromShoppingListId: 7, toShoppingListId: 8 });
        expect(toast.success).toHaveBeenCalledWith("Moved 2 suggestions to Hardware · 1 duplicate dropped.");
      });
    });
  });
});
