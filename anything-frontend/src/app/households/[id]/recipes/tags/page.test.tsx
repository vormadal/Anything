import { screen, waitFor } from "@testing-library/react";
import { renderWithClient } from "@/__tests__/utils/test-utils";
import RecipeTagsPage from "./page";

const mockCatalogGet = jest.fn();
const mockByName = jest.fn(() => ({
  put: jest.fn(),
  delete: jest.fn(),
}));

jest.mock("@/lib/apiClient", () => ({
  apiClient: {
    api: {
      recipes: {
        tags: {
          catalog: { get: (...args: unknown[]) => mockCatalogGet(...args) },
          byName: () => mockByName(),
        },
      },
    },
  },
}));

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useParams: () => ({ id: "1" }),
  usePathname: () => "/households/1/recipes/tags",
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

describe("RecipeTagsPage (household config)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockCatalogGet.mockResolvedValue([]);
    // Default: current user is a household manager (Owner).
    mockGetHouseholdRole.mockReturnValue("Owner");
  });

  describe("Access Control", () => {
    it("redirects non-manager users", async () => {
      localStorage.setItem("user", regularUser);
      localStorage.setItem("accessToken", "test-token");
      mockGetHouseholdRole.mockReturnValue("Member");

      renderWithClient(<RecipeTagsPage />);

      await waitFor(() => {
        expect(mockPush).toHaveBeenCalledWith("/");
      });
    });

    it("renders page for manager users", async () => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");

      renderWithClient(<RecipeTagsPage />);

      await waitFor(() => {
        expect(screen.getByText("No tags yet. Add tags to your recipes to see them here.")).toBeInTheDocument();
      });
    });
  });

  describe("Tags", () => {
    beforeEach(() => {
      localStorage.setItem("user", adminUser);
      localStorage.setItem("accessToken", "test-token");
    });

    it("lists the household's tags", async () => {
      mockCatalogGet.mockResolvedValue([{ name: "dinner", count: 2 }]);
      renderWithClient(<RecipeTagsPage />);

      await waitFor(() => expect(screen.getByText(/dinner/)).toBeInTheDocument());
    });

    it("no longer offers import or export", async () => {
      renderWithClient(<RecipeTagsPage />);

      await waitFor(() =>
        expect(screen.getByText("No tags yet. Add tags to your recipes to see them here.")).toBeInTheDocument()
      );
      expect(screen.queryByRole("tab")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /export/i })).not.toBeInTheDocument();
    });
  });
});
