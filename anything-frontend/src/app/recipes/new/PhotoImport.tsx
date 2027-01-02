"use client";

import { Button } from "@/components/ui/button";
import {
  uploadRecipeImageFile,
  useImportRecipe,
  useParseRecipeFromText,
  useScanRecipePhotos,
} from "@/hooks/useRecipes";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Camera, Loader2, X } from "lucide-react";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

type Phase = "pick" | "scanning" | "review";

interface PickedPhoto {
  file: File;
  url: string;
}

interface PhotoImportProps {
  readonly maxPhotos: number;
  readonly onBack: () => void;
}

const INPUT_CLASS =
  "w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white";

const LABEL_CLASS =
  "block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1";

export function PhotoImport({ maxPhotos, onBack }: PhotoImportProps) {
  const [phase, setPhase] = useState<Phase>("pick");
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [name, setName] = useState("");
  const [ingredientsText, setIngredientsText] = useState("");
  const [stepsText, setStepsText] = useState("");
  const [uncertain, setUncertain] = useState<string[]>([]);
  const [attachPhotos, setAttachPhotos] = useState(true);
  const cancelledRef = useRef(false);
  const objectUrlsRef = useRef<string[]>([]);

  const scanPhotos = useScanRecipePhotos();
  const parseText = useParseRecipeFromText();
  const importRecipe = useImportRecipe();
  const router = useRouter();
  const isOnline = useOnlineStatus();

  useEffect(() => {
    const objectUrls = objectUrlsRef.current;
    return () => objectUrls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const handleFilesSelected = (files: FileList | null) => {
    const room = maxPhotos - photos.length;
    const added = Array.from(files ?? [])
      .slice(0, room)
      .map((file) => ({ file, url: URL.createObjectURL(file) }));
    objectUrlsRef.current.push(...added.map((photo) => photo.url));
    setPhotos([...photos, ...added]);
  };

  const handleScan = async () => {
    setPhase("scanning");
    try {
      const recipe = await scanPhotos.mutateAsync(photos.map((photo) => photo.file));
      if (cancelledRef.current) return;
      setName(recipe.name ?? "");
      setIngredientsText((recipe.ingredients ?? []).join("\n"));
      setStepsText((recipe.steps ?? []).join("\n"));
      setUncertain(recipe.uncertain ?? []);
      setPhase("review");
    } catch (err) {
      if (cancelledRef.current) return;
      toast.error((err as Error).message);
      setPhase("pick");
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() && !ingredientsText.trim() && !stepsText.trim()) return;
    try {
      const parsed = await parseText.mutateAsync({
        name: name.trim() || null,
        ingredientsText,
        stepsText,
      });
      const imported = await importRecipe.mutateAsync({
        name: parsed.name ?? "",
        link: null,
        notes: null,
        ingredients: parsed.ingredients ?? [],
        steps: parsed.steps ?? [],
        imageUrl: null,
      });
      if (attachPhotos) {
        try {
          // One at a time, so they keep their page order on the recipe.
          for (const photo of photos) await uploadRecipeImageFile(imported.id, photo.file);
        } catch {
          toast.warning("Recipe imported, but not every photo could be attached.");
        }
      }
      toast.success("Recipe imported");
      router.replace(`/recipes/${imported.id}?edit=true`);
    } catch {
      toast.error("Failed to import the recipe. Please try again.");
    }
  };

  const backButton = (
    <button
      type="button"
      onClick={() => {
        cancelledRef.current = true;
        onBack();
      }}
      aria-label="Return to import mode selection"
      className="text-sm text-blue-600 dark:text-blue-400 hover:underline mb-2"
    >
      ← Back
    </button>
  );

  if (phase === "pick") {
    return (
      <div className="space-y-4">
        {backButton}
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Add up to {maxPhotos} photos of one recipe, in reading order. They are
          sent to an AI service that reads the recipe, and you can
          review the result before saving.
        </p>
        {photos.length > 0 && (
          <ul className="grid grid-cols-2 gap-3">
            {photos.map((photo, index) => (
              <li key={photo.url} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL, nothing to optimize */}
                <img
                  src={photo.url}
                  alt={`Page ${index + 1}`}
                  className="h-40 w-full rounded-lg object-cover"
                />
                <button
                  type="button"
                  onClick={() => setPhotos(photos.filter((other) => other !== photo))}
                  aria-label={`Remove page ${index + 1}`}
                  className="absolute right-1 top-1 rounded-full bg-black/60 p-1.5 text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {photos.length < maxPhotos && (
          <label className="flex flex-col items-center justify-center gap-2 p-8 rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600 hover:border-blue-500 dark:hover:border-blue-400 cursor-pointer text-gray-500 dark:text-gray-400 transition-colors">
            <Camera className="h-8 w-8" />
            <span className="text-sm font-medium">
              {photos.length === 0 ? "Take or choose photos" : "Add another page"}
            </span>
            <input
              type="file"
              accept="image/*"
              multiple
              aria-label="Recipe photos"
              className="sr-only"
              onChange={(e) => {
                handleFilesSelected(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        )}
        <Button
          type="button"
          onClick={handleScan}
          disabled={photos.length === 0 || !isOnline}
          title={isOnline ? undefined : "Reading a recipe requires an internet connection"}
          className="w-full"
        >
          Read recipe
        </Button>
      </div>
    );
  }

  if (phase === "scanning") {
    return (
      <div className="space-y-4">
        {backButton}
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          Reading the recipe… This can take up to a minute.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleImport} className="space-y-4">
      {backButton}
      <p className="text-sm text-gray-500 dark:text-gray-400">
        Check the text against the photos before importing, especially the
        amounts. Tap a photo to open it in full size.
      </p>
      <div className="flex gap-3 overflow-x-auto">
        {photos.map((photo, index) => (
          <a
            key={photo.url}
            href={photo.url}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- local object URL, nothing to optimize */}
            <img
              src={photo.url}
              alt={`Page ${index + 1}`}
              className="h-72 rounded-lg object-contain"
            />
          </a>
        ))}
      </div>
      {uncertain.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-medium">Hard to read, please check:</p>
          <ul className="list-disc pl-5">
            {uncertain.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <label htmlFor="photo-recipe-name" className={LABEL_CLASS}>
          Name
        </label>
        <input
          id="photo-recipe-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Recipe name"
          className={INPUT_CLASS}
        />
      </div>
      <div>
        <label htmlFor="photo-recipe-ingredients" className={LABEL_CLASS}>
          Ingredients (one per line)
        </label>
        <textarea
          id="photo-recipe-ingredients"
          value={ingredientsText}
          onChange={(e) => setIngredientsText(e.target.value)}
          rows={8}
          placeholder={"250 g flour\n2 eggs"}
          className={INPUT_CLASS}
        />
      </div>
      <div>
        <label htmlFor="photo-recipe-steps" className={LABEL_CLASS}>
          Steps (one per line)
        </label>
        <textarea
          id="photo-recipe-steps"
          value={stepsText}
          onChange={(e) => setStepsText(e.target.value)}
          rows={8}
          placeholder={"Whisk the batter.\nFry thin pancakes."}
          className={INPUT_CLASS}
        />
      </div>
      <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
        <input
          type="checkbox"
          checked={attachPhotos}
          onChange={(e) => setAttachPhotos(e.target.checked)}
          className="h-4 w-4"
        />
        Attach photos to the recipe
      </label>
      <Button
        type="submit"
        disabled={
          parseText.isPending ||
          importRecipe.isPending ||
          (!name.trim() && !ingredientsText.trim() && !stepsText.trim()) ||
          !isOnline
        }
        title={isOnline ? undefined : "Importing a recipe requires an internet connection"}
        className="w-full"
      >
        {parseText.isPending || importRecipe.isPending
          ? "Importing..."
          : "Import Recipe"}
      </Button>
    </form>
  );
}
