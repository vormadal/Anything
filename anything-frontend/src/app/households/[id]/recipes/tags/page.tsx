"use client";

import { PageTitle } from "@/components/PageTitle";
import { RecipeTagsTab } from "@/components/recipes/RecipeTagsTab";
import { useCurrentUser } from "@/hooks/useAuth";
import { canManageHousehold } from "@/lib/roles";
import { useHouseholdContext } from "@/context/HouseholdContext";
import { useRouter, useParams } from "next/navigation";

/**
 * Household-level tag management: rename or delete a tag across every recipe.
 * Bulk tagging (formerly a JSON export/import tab here) is done through the
 * MCP connector's recipe tag tools instead.
 */
export default function RecipeTagsPage() {
  const { data: user } = useCurrentUser();
  const router = useRouter();
  const params = useParams();
  const householdId = typeof params.id === "string" ? params.id : "";
  const { getHouseholdRole, isLoading: householdsLoading } = useHouseholdContext();

  if (
    user &&
    !householdsLoading &&
    !canManageHousehold(getHouseholdRole(Number(householdId)))
  ) {
    router.push("/");
    return null;
  }

  return (
    <div className="container mx-auto px-4 py-4 max-w-lg">
      <PageTitle>Recipe Tags</PageTitle>
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 sm:p-6">
        <RecipeTagsTab />
      </div>
    </div>
  );
}
