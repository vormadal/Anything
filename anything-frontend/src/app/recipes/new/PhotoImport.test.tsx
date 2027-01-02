import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "@/__tests__/utils/test-utils";
import { PhotoImport } from "./PhotoImport";
import { uploadRecipeImageFile } from "@/hooks/useRecipes";
import { toast } from "sonner";

const mockReplace = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
  usePathname: () => "/recipes/new",
}));

const mockScan = jest.fn();
const mockParseText = jest.fn();
const mockImportRecipe = jest.fn();
jest.mock("@/hooks/useRecipes", () => ({
  useScanRecipePhotos: () => ({ mutateAsync: mockScan }),
  useParseRecipeFromText: () => ({ mutateAsync: mockParseText, isPending: false }),
  useImportRecipe: () => ({ mutateAsync: mockImportRecipe, isPending: false }),
  uploadRecipeImageFile: jest.fn(),
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn() },
}));

const mockUpload = uploadRecipeImageFile as jest.Mock;

const scannedRecipe = {
  name: "Pandekager",
  ingredients: ["250 g mel", "2 æg"],
  steps: ["Pisk dejen.", "Bag tynde pandekager."],
  uncertain: [] as string[],
};

const parsedResponse = {
  name: "Pandekager",
  ingredients: [{ amount: 250, unit: "g", name: "mel" }],
  steps: [{ order: 1, text: "Pisk dejen." }],
};

const page = (name: string) => new File([name], name, { type: "image/jpeg" });
const page1 = page("page1.jpg");
const page2 = page("page2.jpg");

async function pickPhotos(...files: File[]) {
  const user = userEvent.setup();
  render(<PhotoImport maxPhotos={2} onBack={jest.fn()} />);
  await user.upload(screen.getByLabelText("Recipe photos"), files);
  return user;
}

async function scan(...files: File[]) {
  const user = await pickPhotos(...files);
  await user.click(screen.getByRole("button", { name: "Read recipe" }));
  return user;
}

describe("PhotoImport", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    let nextUrl = 0;
    URL.createObjectURL = jest.fn(() => `blob:photo-${nextUrl++}`);
    URL.revokeObjectURL = jest.fn();
    mockScan.mockResolvedValue(scannedRecipe);
    mockParseText.mockResolvedValue(parsedResponse);
    mockImportRecipe.mockResolvedValue({ id: 42 });
    mockUpload.mockResolvedValue(undefined);
  });

  it("can't scan before a photo is added", () => {
    render(<PhotoImport maxPhotos={2} onBack={jest.fn()} />);

    expect(screen.getByRole("button", { name: "Read recipe" })).toBeDisabled();
  });

  it("keeps at most maxPhotos and lets a page be removed", async () => {
    const user = await pickPhotos(page1, page2, page("page3.jpg"));

    expect(screen.getAllByRole("img")).toHaveLength(2);
    expect(screen.queryByLabelText("Recipe photos")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove page 1" }));
    await user.click(screen.getByRole("button", { name: "Read recipe" }));

    expect(mockScan).toHaveBeenCalledWith([page2]);
  });

  it("scans all pages together and prefills the review next to the photos", async () => {
    await scan(page1, page2);

    expect(await screen.findByLabelText("Name")).toHaveValue("Pandekager");
    expect(mockScan).toHaveBeenCalledWith([page1, page2]);
    expect(screen.getByLabelText("Ingredients (one per line)")).toHaveValue("250 g mel\n2 æg");
    expect(screen.getByLabelText("Steps (one per line)")).toHaveValue("Pisk dejen.\nBag tynde pandekager.");
    expect(screen.getByRole("img", { name: "Page 2" })).toBeInTheDocument();
    expect(screen.queryByText(/hard to read/i)).not.toBeInTheDocument();
  });

  it("points out what was hard to read", async () => {
    mockScan.mockResolvedValue({ ...scannedRecipe, uncertain: ["Mængden af mel"] });
    await scan(page1);

    expect(await screen.findByText("Hard to read, please check:")).toBeInTheDocument();
    expect(screen.getByText("Mængden af mel")).toBeInTheDocument();
  });

  it("imports the reviewed text, attaches every photo and navigates to edit", async () => {
    const user = await scan(page1, page2);
    const nameInput = await screen.findByLabelText("Name");
    await user.clear(nameInput);
    await user.type(nameInput, "Corrected name");
    await user.click(screen.getByRole("button", { name: "Import Recipe" }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/recipes/42?edit=true"));
    expect(mockParseText).toHaveBeenCalledWith({
      name: "Corrected name",
      ingredientsText: "250 g mel\n2 æg",
      stepsText: "Pisk dejen.\nBag tynde pandekager.",
    });
    expect(mockImportRecipe).toHaveBeenCalledWith({
      name: "Pandekager",
      link: null,
      notes: null,
      ingredients: parsedResponse.ingredients,
      steps: parsedResponse.steps,
      imageUrl: null,
    });
    expect(mockUpload.mock.calls).toEqual([[42, page1], [42, page2]]);
  });

  it("skips the photo upload when the attach checkbox is unchecked", async () => {
    const user = await scan(page1);
    await user.click(await screen.findByLabelText("Attach photos to the recipe"));
    await user.click(screen.getByRole("button", { name: "Import Recipe" }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/recipes/42?edit=true"));
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("still navigates when a photo upload fails", async () => {
    mockUpload.mockRejectedValue(new Error("upload failed"));
    const user = await scan(page1);
    await user.click(await screen.findByRole("button", { name: "Import Recipe" }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/recipes/42?edit=true"));
    expect(toast.warning).toHaveBeenCalled();
  });

  it("keeps the photos and shows why when the scan fails", async () => {
    mockScan.mockRejectedValue(new Error("No recipe found"));
    await scan(page1);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No recipe found"));
    expect(screen.getByRole("button", { name: "Read recipe" })).toBeEnabled();
    expect(screen.getByRole("img", { name: "Page 1" })).toBeInTheDocument();
  });

  it("ignores a scan that finishes after the user went back", async () => {
    let finishScan: (recipe: typeof scannedRecipe) => void = () => {};
    mockScan.mockReturnValue(new Promise((resolve) => { finishScan = resolve; }));
    const user = await scan(page1);

    await user.click(screen.getByRole("button", { name: "Return to import mode selection" }));
    finishScan(scannedRecipe);
    await Promise.resolve();

    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  });
});
