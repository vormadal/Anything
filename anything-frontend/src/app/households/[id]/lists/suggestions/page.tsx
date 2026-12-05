"use client";

import { PageTitle } from "@/components/PageTitle";
import { SuggestionsTab } from "@/components/suggestions/SuggestionsTab";
import { useCurrentUser } from "@/hooks/useAuth";
import { canManageHousehold } from "@/lib/roles";
import { useHouseholdContext } from "@/context/HouseholdContext";
import { useRouter, useParams } from "next/navigation";

// Categories, import/export and duplicate merging used to live here as tabs; they're
// now done by an agent over the MCP connector (see /households/[id]/claude).
export default function SuggestionsPage() {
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
      <PageTitle>Suggestions</PageTitle>
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 sm:p-6">
        <SuggestionsTab />
      </div>
    </div>
  );
}
