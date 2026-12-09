/**
 * Shared Tailwind classes for the recipe edit screen.
 *
 * Fields are 44px tall (a comfortable touch target) and use `text-base` below
 * `sm` because iOS Safari zooms the page when a focused input is under 16px.
 * `min-w-0` lets them shrink inside flex/grid rows instead of pushing the row
 * past the screen edge, which is what the old cook-time/servings row did.
 */
export const recipeFieldClass =
  "w-full min-w-0 h-11 px-3 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed";

export const recipeLabelClass = "block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1";

export const recipeCardClass =
  "rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4";

export const recipeSectionHeadingClass =
  "text-xs font-semibold uppercase tracking-widest text-gray-500 dark:text-gray-400";
