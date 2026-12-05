"use client";

import { useState, useSyncExternalStore } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bot, Copy, KeyRound, Plus, X } from "lucide-react";
import { PageTitle } from "@/components/PageTitle";
import { LoadErrorState } from "@/components/LoadErrorState";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/useAuth";
import { usePageActions } from "@/hooks/usePageActions";
import {
  usePersonalAccessTokens,
  useCreatePersonalAccessToken,
  useRevokePersonalAccessToken,
  type CreatedPersonalAccessTokenResponse,
  type PersonalAccessTokenResponse,
} from "@/hooks/usePersonalAccessTokens";
import { useHouseholdContext } from "@/context/HouseholdContext";
import { canManageHousehold } from "@/lib/roles";
import { loadFailure } from "@/lib/queryState";

const DEFAULT_TOKEN_NAME = "Claude";
const MCP_PATH = "/mcp";

const subscribeNever = () => () => {};

/** The connector URL, built from wherever the app is served (empty during prerender). */
function useMcpUrl() {
  const origin = useSyncExternalStore(
    subscribeNever,
    () => window.location.origin,
    () => "",
  );
  return origin ? `${origin}${MCP_PATH}` : "";
}

async function copyToClipboard(value: string, what: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${what} copied.`);
  } catch {
    toast.error(`Couldn't copy the ${what.toLowerCase()}.`);
  }
}

function formatDate(value: Date | string | null | undefined) {
  return value ? new Date(value).toLocaleDateString() : null;
}

function CopyField({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{label}</p>
      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate px-2 py-1.5 text-xs bg-gray-100 dark:bg-gray-700 rounded-md text-gray-900 dark:text-white">
          {value}
        </code>
        <Button size="sm" variant="outline" onClick={() => copyToClipboard(value, label)} aria-label={`Copy ${label.toLowerCase()}`}>
          <Copy className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function NewTokenPanel({ token, onDone }: Readonly<{ token: CreatedPersonalAccessTokenResponse; onDone: () => void }>) {
  return (
    <div className="mb-4 p-3 border border-amber-300 dark:border-amber-700 rounded-md bg-amber-50 dark:bg-amber-900/20 flex flex-col gap-3">
      <p className="text-sm text-gray-900 dark:text-white">
        Copy this token now. You won&apos;t be able to see it again.
      </p>
      <CopyField label="Token" value={token.token ?? ""} />
      <div className="flex justify-end">
        <Button size="sm" onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}

const EMPTY_MESSAGE_CLASSES = "text-center text-gray-400 dark:text-gray-500 text-sm py-8";

function TokenList({
  tokens,
  isLoading,
  isRevoking,
  onRevoke,
}: Readonly<{
  tokens: PersonalAccessTokenResponse[];
  isLoading: boolean;
  isRevoking: boolean;
  onRevoke: (id: number) => void;
}>) {
  if (isLoading) return <p className={EMPTY_MESSAGE_CLASSES}>Loading...</p>;
  if (tokens.length === 0) return <p className={EMPTY_MESSAGE_CLASSES}>No tokens yet.</p>;

  return (
    <ul className="space-y-2">
      {tokens.map((token) => (
        <li
          key={token.id}
          className="flex items-center justify-between gap-3 p-3 border border-gray-200 dark:border-gray-700 rounded-md"
        >
          <div className="min-w-0">
            <p className="text-sm text-gray-900 dark:text-white truncate">{token.name}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              <code>{token.tokenPrefix}…</code> · created {formatDate(token.createdOn)}
              {token.lastUsedOn ? ` · last used ${formatDate(token.lastUsedOn)}` : " · never used"}
            </p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onRevoke(token.id!)}
            disabled={isRevoking}
            aria-label={`Revoke ${token.name}`}
            className="shrink-0 text-red-600 hover:text-red-700 dark:text-red-400"
          >
            <X className="h-4 w-4" />
          </Button>
        </li>
      ))}
    </ul>
  );
}

export default function HouseholdClaudePage() {
  const { data: user } = useCurrentUser();
  const router = useRouter();
  const params = useParams();
  const householdId = Number(typeof params.id === "string" ? params.id : "");
  const { getHouseholdRole, isLoading: householdsLoading } = useHouseholdContext();
  const mcpUrl = useMcpUrl();

  const tokensQuery = usePersonalAccessTokens(householdId);
  const createToken = useCreatePersonalAccessToken(householdId);
  const revokeToken = useRevokePersonalAccessToken(householdId);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [tokenName, setTokenName] = useState(DEFAULT_TOKEN_NAME);
  const [created, setCreated] = useState<CreatedPersonalAccessTokenResponse | null>(null);

  usePageActions([{ label: "New token", icon: Plus, onSelect: () => setShowCreateForm(true) }]);

  if (user && !householdsLoading && !canManageHousehold(getHouseholdRole(householdId))) {
    router.push("/");
    return null;
  }

  const handleCreate = async () => {
    if (!tokenName.trim()) return;
    try {
      setCreated(await createToken.mutateAsync(tokenName.trim()));
      setShowCreateForm(false);
      setTokenName(DEFAULT_TOKEN_NAME);
    } catch {
      toast.error("Failed to create token.");
    }
  };

  const handleRevoke = async (id: number) => {
    try {
      await revokeToken.mutateAsync(id);
    } catch {
      toast.error("Failed to revoke token.");
    }
  };

  const tokens = tokensQuery.data ?? [];
  const failure = loadFailure(tokensQuery);

  return (
    <div className="container mx-auto px-4 py-4 max-w-lg flex flex-col gap-4">
      <PageTitle>Claude</PageTitle>

      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 sm:p-6 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Bot className="h-5 w-5 text-gray-500 dark:text-gray-400" />
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Categorize with Claude</h2>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Connect Claude to this household and ask it to sort your shopping suggestions into categories.
        </p>
        <ol className="list-decimal list-inside text-sm text-gray-700 dark:text-gray-300 space-y-1">
          <li>Create a token below and copy it.</li>
          <li>In Claude, open Settings → Connectors and add a custom connector with this URL.</li>
          <li>Add the request header <code className="text-xs">Authorization</code> with the value <code className="text-xs">Bearer</code> followed by your token.</li>
          <li>Ask Claude: &ldquo;Categorize my uncategorized shopping items&rdquo;.</li>
        </ol>
        {mcpUrl && <CopyField label="Connector URL" value={mcpUrl} />}
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 sm:p-6">
        <div className="flex items-center gap-2 mb-1">
          <KeyRound className="h-5 w-5 text-gray-500 dark:text-gray-400" />
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Access tokens</h2>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
          A token only works for this household. Revoke it if a device is lost.
        </p>

        {created && <NewTokenPanel token={created} onDone={() => setCreated(null)} />}

        {showCreateForm && (
          <div className="mb-4 p-3 border border-blue-200 dark:border-blue-700 rounded-md bg-blue-50 dark:bg-blue-900/20 flex flex-col gap-2">
            <input
              type="text"
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="Token name"
              aria-label="Token name"
              maxLength={100}
              required
              className="w-full px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
            />
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="outline" onClick={() => setShowCreateForm(false)}>Cancel</Button>
              <Button size="sm" onClick={handleCreate} disabled={!tokenName.trim() || createToken.isPending}>
                Create token
              </Button>
            </div>
          </div>
        )}

        {failure.failed ? (
          <LoadErrorState what="tokens" onRetry={failure.retry} isRetrying={failure.isRetrying} />
        ) : (
          <TokenList
            tokens={tokens}
            isLoading={tokensQuery.isLoading}
            isRevoking={revokeToken.isPending}
            onRevoke={handleRevoke}
          />
        )}
      </div>
    </div>
  );
}
