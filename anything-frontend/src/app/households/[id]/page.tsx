"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useHeaderActions } from "@/context/PageActionsContext";
import { PageTitle } from "@/components/PageTitle";
import { HeaderMenu } from "@/components/HeaderMenu";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useHousehold,
  useUpdateHousehold,
  useDeleteHousehold,
  useRemoveHouseholdMember,
  useUpdateHouseholdMemberRole,
  type HouseholdMember,
} from "@/hooks/useHouseholds";
import { useCreateInvite } from "@/hooks/useAuth";
import { useHouseholdContext } from "@/context/HouseholdContext";
import { canManageHousehold, isHouseholdOwner, HOUSEHOLD_ROLES } from "@/lib/roles";
import {
  Copy,
  Link,
  Pencil,
  Trash2,
  UserPlus,
  Crown,
  Shield,
  User,
  Users,
  Settings,
  ListChecks,
  LayoutTemplate,
  Tag,
  Tags,
  Ruler,
  ChevronRight,
  Search,
  Bot,
} from "lucide-react";
import { toast } from "sonner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export default function HouseholdDetailPage() {
  const params = useParams();
  const rawId = params.id;
  const householdId =
    typeof rawId === "string" && rawId !== "" ? Number(rawId) : NaN;
  const isValidId = Number.isFinite(householdId) && householdId > 0;

  const { data: household, isLoading } = useHousehold(isValidId ? householdId : null);
  const { selectedHouseholdId, getHouseholdRole } = useHouseholdContext();
  const currentRole = getHouseholdRole(isValidId ? householdId : null);
  const canManage = canManageHousehold(currentRole);
  const isOwner = isHouseholdOwner(currentRole);
  const updateHousehold = useUpdateHousehold();
  const deleteHousehold = useDeleteHousehold();
  const createInvite = useCreateInvite();
  const removeMember = useRemoveHouseholdMember();
  const updateMemberRole = useUpdateHouseholdMemberRole();
  const router = useRouter();
  const { setHeaderActions } = useHeaderActions();
  const isOnline = useOnlineStatus();

  const [showRename, setShowRename] = useState(false);
  const [newName, setNewName] = useState("");
  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteData, setInviteData] = useState<{ email: string; url: string } | null>(null);
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<HouseholdMember | null>(null);
  const [showDeleteHousehold, setShowDeleteHousehold] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState("");

  useEffect(() => {
    if (household && canManage) {
      setHeaderActions(
        <HeaderMenu
          items={[
            {
              label: "Rename household",
              icon: Pencil,
              onSelect: () => {
                setNewName(household.name);
                setShowRename(true);
              },
              disabled: !isOnline,
            },
          ]}
        />
      );
    }
    return () => {
      setHeaderActions(null);
    };
  }, [setHeaderActions, household, canManage, isOnline]);

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !isValidId) return;
    try {
      await updateHousehold.mutateAsync({ id: householdId, name: newName.trim() });
      setShowRename(false);
    } catch {
      toast.error("Failed to rename household");
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidId || !inviteEmail.trim()) return;
    try {
      const result = await createInvite.mutateAsync({ email: inviteEmail.trim(), householdId });
      if (!result?.inviteUrl) {
        toast.error("Failed to get invite URL from server");
        return;
      }
      const fullUrl = `${window.location.origin}${result.inviteUrl}`;
      setInviteData({ email: inviteEmail.trim(), url: fullUrl });
      setInviteEmail("");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create invite";
      toast.error(message);
    }
  };

  const copyInviteLink = async () => {
    if (!inviteData) return;
    try {
      await navigator.clipboard.writeText(inviteData.url);
      toast.success("Copied to clipboard!");
    } catch {
      toast.error("Failed to copy to clipboard");
    }
  };

  const handleCloseInvite = () => {
    setShowInvite(false);
    setInviteEmail("");
    setInviteData(null);
  };

  const promptRemoveMember = (member: HouseholdMember) => {
    setMemberToRemove(member);
    setRemoveConfirmOpen(true);
  };

  const handleRemoveMember = async () => {
    if (!memberToRemove || !isValidId) return;
    try {
      await removeMember.mutateAsync({ householdId, userId: memberToRemove.userId });
      setRemoveConfirmOpen(false);
      setMemberToRemove(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to remove member";
      toast.error(message);
    }
  };

  const handleDeleteHousehold = async () => {
    if (!isValidId || !household || deleteConfirmName !== household.name) return;
    try {
      await deleteHousehold.mutateAsync(householdId);
      toast.success("Household deleted");
      router.push("/households");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to delete household";
      toast.error(message);
    }
  };

  const handleChangeRole = async (member: HouseholdMember, role: string) => {
    if (!isValidId || member.role === role) return;
    try {
      await updateMemberRole.mutateAsync({ householdId, userId: member.userId, role });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to update role";
      toast.error(message);
    }
  };

  if (!isValidId) {
    return (
      <div className="container mx-auto px-4 py-8 text-center">
        <p className="text-gray-500 dark:text-gray-400">Invalid household ID.</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="text-sm text-gray-500 dark:text-gray-400 py-8 text-center">
        Loading...
      </div>
    );
  }

  if (!household) {
    return (
      <div className="container mx-auto px-4 py-8 text-center">
        <p className="text-gray-500 dark:text-gray-400">Household not found.</p>
      </div>
    );
  }

  const owners = household.members.filter((m) => m.role === "Owner");
  const members = household.members.filter((m) => m.role !== "Owner");

  return (
    <div className="container mx-auto px-4 py-4 max-w-xl space-y-4">
      <PageTitle>{household.name}</PageTitle>

      {/* Household info */}
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            {household.name}
          </h2>
          {householdId === selectedHouseholdId && (
            <span className="text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 px-2 py-0.5 rounded-full">
              Active
            </span>
          )}
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Created {new Date(household.createdOn).toLocaleDateString()}
        </p>
      </div>

      {/* Members section */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">
            <Users className="h-4 w-4" />
            Members ({household.members.length})
          </h2>
          {canManage && (
            <Button
              variant="ghost"
              size="sm"
              className="text-xs"
              onClick={() => setShowInvite(true)}
              disabled={!isOnline}
              title={isOnline ? undefined : "Inviting a member requires an internet connection"}
            >
              <UserPlus className="h-3.5 w-3.5 mr-1" />
              Invite member
            </Button>
          )}
        </div>

        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
          {/* Owners first */}
          {owners.map((member) => (
            <MemberRow
              key={member.userId}
              member={member}
              canManage={canManage}
              canChangeRoles={isOwner}
              onRemove={promptRemoveMember}
              onChangeRole={handleChangeRole}
              removePending={removeMember.isPending}
              roleChangePending={updateMemberRole.isPending}
              isOnline={isOnline}
            />
          ))}
          {/* Then regular members */}
          {members.map((member) => (
            <MemberRow
              key={member.userId}
              member={member}
              canManage={canManage}
              canChangeRoles={isOwner}
              onRemove={promptRemoveMember}
              onChangeRole={handleChangeRole}
              removePending={removeMember.isPending}
              roleChangePending={updateMemberRole.isPending}
              isOnline={isOnline}
            />
          ))}
        </div>
      </div>

      {/* Configuration section — household managers (Owner/Admin) only */}
      {canManage && (
        <div>
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-1.5 mb-2">
            <Settings className="h-4 w-4" />
            Configuration
          </h2>

          <div className="mb-3">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider px-1 mb-1">
              Lists
            </p>
            <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
              <ConfigCard
                href={`/households/${householdId}/lists/suggestions`}
                icon={ListChecks}
                title="Suggestions"
                description="Shopping list autocomplete options"
                onClick={(href) => router.push(href)}
              />
              <ConfigCard
                href={`/households/${householdId}/lists/suggestions?tab=categories`}
                icon={Tag}
                title="Suggestion Categories"
                description="Organise suggestions into categories"
                onClick={(href) => router.push(href)}
              />
              <ConfigCard
                href={`/households/${householdId}/lists/templates`}
                icon={LayoutTemplate}
                title="Templates"
                description="Manage reusable list templates"
                onClick={(href) => router.push(href)}
              />
            </div>
          </div>

          <div className="mb-3">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider px-1 mb-1">
              Recipes
            </p>
            <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
              <ConfigCard
                href={`/households/${householdId}/recipes/tags`}
                icon={Tags}
                title="Recipe Tags"
                description="Manage tags for filtering recipes"
                onClick={(href) => router.push(href)}
              />
            </div>
          </div>

          <div className="mb-3">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider px-1 mb-1">
              Shared
            </p>
            <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
              <ConfigCard
                href={`/households/${householdId}/units`}
                icon={Ruler}
                title="Units"
                description="Measurement units for recipes & lists"
                onClick={(href) => router.push(href)}
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider px-1 mb-1">
              Search
            </p>
            <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
              <ConfigCard
                href={`/households/${householdId}/search`}
                icon={Search}
                title="Search Index"
                description="What's currently searchable for your household"
                onClick={(href) => router.push(href)}
              />
            </div>
          </div>

          <div className="mt-3">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider px-1 mb-1">
              Integrations
            </p>
            <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
              <ConfigCard
                href={`/households/${householdId}/claude`}
                icon={Bot}
                title="Claude"
                description="Categorize shopping items from Claude"
                onClick={(href) => router.push(href)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Danger zone — Owner only */}
      {isOwner && (
        <div>
          <h2 className="text-sm font-semibold text-red-600 dark:text-red-400 flex items-center gap-1.5 mb-2">
            <Trash2 className="h-4 w-4" />
            Danger Zone
          </h2>
          <div className="bg-white dark:bg-gray-800 rounded-lg border border-red-200 dark:border-red-900/50 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                Delete this household
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Permanently removes the household for all members. This cannot be undone.
              </p>
            </div>
            <Button
              variant="destructive"
              size="sm"
              className="shrink-0"
              onClick={() => {
                setDeleteConfirmName("");
                setShowDeleteHousehold(true);
              }}
              disabled={!isOnline}
              title={isOnline ? undefined : "Deleting a household requires an internet connection"}
            >
              Delete
            </Button>
          </div>
        </div>
      )}

      {/* Invite member dialog */}
      <Dialog open={showInvite} onOpenChange={handleCloseInvite}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite Member</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Generate a one-time invite link. New users will register with it; existing users will see a notification to accept.
          </p>
          <form onSubmit={handleInvite} className="mt-2 space-y-2">
            <label htmlFor="invite-email" className="sr-only">Email address</label>
            <input
              id="invite-email"
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="user@example.com"
              required
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
              autoFocus
            />
            <Button
              type="submit"
              className="w-full"
              disabled={createInvite.isPending || !isOnline}
              title={isOnline ? undefined : "Creating an invite requires an internet connection"}
            >
              {createInvite.isPending ? "Creating..." : "Create Invite Link"}
            </Button>
          </form>

          {inviteData && (
            <div className="mt-2 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-md p-4">
              <div className="flex items-center gap-2 mb-1">
                <Link className="h-4 w-4 text-green-700 dark:text-green-300 shrink-0" />
                <p className="text-sm font-medium text-green-800 dark:text-green-200">
                  Link created for <span className="font-semibold">{inviteData.email}</span>
                </p>
              </div>
              <p className="text-xs text-green-600 dark:text-green-400 mb-3">
                Expires in 7 days. Share this link or ask the user to check their household invitations.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteData.url}
                  className="flex-1 min-w-0 px-3 py-2 bg-white dark:bg-gray-800 border border-green-300 dark:border-green-700 rounded text-xs text-gray-700 dark:text-gray-300"
                />
                <Button
                  onClick={copyInviteLink}
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  aria-label="Copy invite link"
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          <div className="flex justify-end mt-2">
            <Button variant="ghost" size="sm" onClick={handleCloseInvite}>
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Rename dialog */}
      <Dialog open={showRename} onOpenChange={setShowRename}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Household</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRename} className="mt-4 space-y-4">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Household name"
              required
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
              autoFocus
            />
            <div className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowRename(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={updateHousehold.isPending || !isOnline}
                title={isOnline ? undefined : "Renaming a household requires an internet connection"}
              >
                {updateHousehold.isPending ? "Saving..." : "Save"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Remove member confirmation dialog */}
      <Dialog open={removeConfirmOpen} onOpenChange={setRemoveConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove Member</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Remove <span className="font-medium">{memberToRemove?.name}</span> from this household?
          </p>
          <div className="flex gap-2 justify-end mt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRemoveConfirmOpen(false);
                setMemberToRemove(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleRemoveMember}
              disabled={removeMember.isPending || !isOnline}
              title={isOnline ? undefined : "Removing a member requires an internet connection"}
            >
              {removeMember.isPending ? "Removing..." : "Remove"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete household confirmation dialog */}
      <Dialog open={showDeleteHousehold} onOpenChange={setShowDeleteHousehold}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Household</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            This permanently deletes <span className="font-medium">{household.name}</span> and
            all of its data for every member. This cannot be undone.
          </p>
          <div className="space-y-2 mt-2">
            <label htmlFor="delete-confirm-name" className="text-xs text-gray-500 dark:text-gray-400">
              Type <span className="font-medium">{household.name}</span> to confirm.
            </label>
            <input
              id="delete-confirm-name"
              type="text"
              value={deleteConfirmName}
              onChange={(e) => setDeleteConfirmName(e.target.value)}
              placeholder={household.name}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-gray-700 dark:text-white"
              autoFocus
            />
          </div>
          <div className="flex gap-2 justify-end mt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowDeleteHousehold(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleDeleteHousehold}
              disabled={deleteHousehold.isPending || deleteConfirmName !== household.name || !isOnline}
              title={isOnline ? undefined : "Deleting a household requires an internet connection"}
            >
              {deleteHousehold.isPending ? "Deleting..." : "Delete Household"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ConfigCard({
  href,
  icon: Icon,
  title,
  description,
  onClick,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  onClick: (href: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onClick(href)}
      className="flex items-center gap-3 w-full px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
    >
      <div className="w-8 h-8 rounded-md bg-gray-100 dark:bg-gray-700 flex items-center justify-center flex-shrink-0">
        <Icon className="h-4 w-4 text-gray-500 dark:text-gray-400" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900 dark:text-white">{title}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">{description}</p>
      </div>
      <ChevronRight className="h-4 w-4 text-gray-400 flex-shrink-0" />
    </button>
  );
}

function MemberRoleIcon({ role }: { role: string }) {
  if (role === HOUSEHOLD_ROLES.OWNER) {
    return <Crown className="h-4 w-4 text-amber-500" />;
  }
  if (role === HOUSEHOLD_ROLES.ADMIN) {
    return <Shield className="h-4 w-4 text-blue-500" />;
  }
  return <User className="h-4 w-4 text-gray-400" />;
}

function MemberRow({
  member,
  canManage,
  canChangeRoles,
  onRemove,
  onChangeRole,
  removePending,
  roleChangePending,
  isOnline,
}: {
  member: HouseholdMember;
  canManage: boolean;
  canChangeRoles: boolean;
  onRemove: (member: HouseholdMember) => void;
  onChangeRole: (member: HouseholdMember, role: string) => void;
  removePending: boolean;
  roleChangePending: boolean;
  isOnline: boolean;
}) {
  const isOwner = member.role === HOUSEHOLD_ROLES.OWNER;
  // Only an Owner can change roles; the Owner row itself is changed via transfer
  // (promoting another member to Owner), so it has no inline selector.
  const showRoleSelect = canChangeRoles && !isOwner;
  // Managers can remove members, but Owners can't be removed here (transfer first).
  const showRemove = canManage && !isOwner;

  return (
    <div className="px-4 py-3 flex items-center gap-3">
      <div className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center flex-shrink-0">
        <MemberRoleIcon role={member.role} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
          {member.name}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
          {member.email}
        </p>
      </div>
      {showRoleSelect ? (
        <select
          value={member.role}
          onChange={(e) => onChangeRole(member, e.target.value)}
          disabled={roleChangePending || !isOnline}
          title={isOnline ? undefined : "Changing a member's role requires an internet connection"}
          aria-label={`Change role for ${member.name}`}
          className="text-xs border border-gray-300 dark:border-gray-600 rounded-md px-2 py-1 bg-white dark:bg-gray-700 dark:text-white flex-shrink-0"
        >
          <option value={HOUSEHOLD_ROLES.MEMBER}>Member</option>
          <option value={HOUSEHOLD_ROLES.ADMIN}>Admin</option>
          <option value={HOUSEHOLD_ROLES.OWNER}>Make owner</option>
        </select>
      ) : (
        <span className="text-xs text-gray-500 dark:text-gray-400 capitalize flex-shrink-0">
          {member.role}
        </span>
      )}
      {showRemove && (
        <button
          type="button"
          onClick={() => onRemove(member)}
          disabled={removePending || !isOnline}
          title={isOnline ? undefined : "Removing a member requires an internet connection"}
          className="p-1.5 text-gray-400 hover:text-red-500 transition-colors flex-shrink-0"
          aria-label={`Remove ${member.name}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
