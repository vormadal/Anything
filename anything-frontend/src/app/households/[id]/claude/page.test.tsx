import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithClient, expandPageActions } from "@/__tests__/utils/test-utils";
import HouseholdClaudePage from "./page";
import { toast } from "sonner";

const mockTokensGet = jest.fn();
const mockTokensPost = jest.fn();
const mockTokenDelete = jest.fn();
const mockById = jest.fn();

jest.mock("@/lib/apiClient", () => ({
  HOUSEHOLD_HEADER: "X-Household-Id",
  apiClient: {
    api: {
      personalAccessTokens: {
        get: (...args: unknown[]) => mockTokensGet(...args),
        post: (...args: unknown[]) => mockTokensPost(...args),
        byId: (id: number) => {
          mockById(id);
          return { delete: (...args: unknown[]) => mockTokenDelete(...args) };
        },
      },
    },
  },
}));

// The route [id] (2) differs from the active household (1) so the tests prove
// every call is pinned to the household in the URL — a token is bound to it.
const ROUTE_HOUSEHOLD_ID = "2";
const EXPECTED_SCOPED_CONFIG = { headers: { "X-Household-Id": ROUTE_HOUSEHOLD_ID } };

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
  Toaster: () => null,
}));

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useParams: () => ({ id: ROUTE_HOUSEHOLD_ID }),
  usePathname: () => "/households/2/claude",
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

const existingToken = {
  id: 1,
  name: "Claude on my phone",
  tokenPrefix: "anyt_3f9a2c",
  createdOn: new Date("2025-01-10T09:00:00Z"),
  lastUsedOn: null,
};
const SECRET = "anyt_" + "a".repeat(64);

describe("HouseholdClaudePage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("user", JSON.stringify({ email: "owner@test.com", name: "Owner", role: "User" }));
    localStorage.setItem("accessToken", "test-token");
    mockGetHouseholdRole.mockReturnValue("Owner");
    mockTokensGet.mockResolvedValue([existingToken]);
  });

  it("lists tokens for the household in the URL, without secrets", async () => {
    renderWithClient(<HouseholdClaudePage />);

    expect(await screen.findByText("Claude on my phone")).toBeInTheDocument();
    expect(screen.getByText(/never used/)).toBeInTheDocument();
    expect(mockTokensGet).toHaveBeenCalledWith(EXPECTED_SCOPED_CONFIG);
  });

  it("shows the connector URL for this origin", async () => {
    renderWithClient(<HouseholdClaudePage />);

    expect(await screen.findByText(`${window.location.origin}/mcp`)).toBeInTheDocument();
  });

  it("shows a newly created token once, until dismissed", async () => {
    const user = userEvent.setup();
    mockTokensPost.mockResolvedValueOnce({
      id: 2,
      name: "Claude",
      tokenPrefix: "anyt_aaaaaa",
      createdOn: new Date(),
      token: SECRET,
    });

    renderWithClient(<HouseholdClaudePage />);
    await screen.findByText("Claude on my phone");

    await expandPageActions(user);
    await user.click(screen.getByRole("button", { name: "New token" }));
    await user.click(screen.getByRole("button", { name: "Create token" }));

    expect(await screen.findByText(SECRET)).toBeInTheDocument();
    expect(mockTokensPost).toHaveBeenCalledWith({ name: "Claude" }, EXPECTED_SCOPED_CONFIG);

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
  });

  it("revokes a token", async () => {
    const user = userEvent.setup();
    mockTokenDelete.mockResolvedValueOnce(undefined);

    renderWithClient(<HouseholdClaudePage />);
    await user.click(await screen.findByRole("button", { name: "Revoke Claude on my phone" }));

    await waitFor(() => expect(mockTokenDelete).toHaveBeenCalledWith(EXPECTED_SCOPED_CONFIG));
    expect(mockById).toHaveBeenCalledWith(1);
  });

  it("shows an error toast when creating fails", async () => {
    const user = userEvent.setup();
    mockTokensPost.mockRejectedValueOnce(new Error("409"));

    renderWithClient(<HouseholdClaudePage />);
    await screen.findByText("Claude on my phone");

    await expandPageActions(user);
    await user.click(screen.getByRole("button", { name: "New token" }));
    await user.click(screen.getByRole("button", { name: "Create token" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Failed to create token."));
  });

  it("shows a load error instead of the empty state when the list fails", async () => {
    mockTokensGet.mockRejectedValue(new Error("offline"));

    renderWithClient(<HouseholdClaudePage />);

    expect(await screen.findByText(/Couldn't load tokens/)).toBeInTheDocument();
    expect(screen.queryByText("No tokens yet.")).not.toBeInTheDocument();
  });

  it("redirects members who can't manage the household", async () => {
    mockGetHouseholdRole.mockReturnValue("Member");

    renderWithClient(<HouseholdClaudePage />);

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/"));
  });
});
