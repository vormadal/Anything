"use client";

import { useRef } from "react";
import { ImagePlus } from "lucide-react";
import { useUploadRecipeImage } from "@/hooks/useRecipes";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

interface RecipeImageUploadProps {
  recipeId: number;
  onSuccess: () => void;
}

/** A dashed "Add photo" tile that sits at the end of the recipe edit photo strip. */
export function RecipeImageUpload({ recipeId, onSuccess }: RecipeImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { mutateAsync: uploadImage, isPending, error } = useUploadRecipeImage(recipeId);
  const isOnline = useOnlineStatus();

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      await uploadImage(file);
      onSuccess();
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="shrink-0">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />
      <button
        type="button"
        disabled={isPending || !isOnline}
        title={isOnline ? undefined : "Uploading a photo requires an internet connection"}
        onClick={() => inputRef.current?.click()}
        className="h-20 w-28 flex flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-gray-300 dark:border-gray-600 text-sm font-medium text-gray-600 dark:text-gray-300 hover:border-blue-500 hover:text-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <ImagePlus className="h-5 w-5" aria-hidden="true" />
        {isPending ? "Uploading..." : "Add photo"}
      </button>
      {error && (
        <p className="text-sm text-red-500 mt-1 max-w-28">{error.message}</p>
      )}
    </div>
  );
}
