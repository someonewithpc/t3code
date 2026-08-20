/**
 * Profile picker and custom-profile management for the keybindings page.
 *
 * A profile decides the whole starting set of bindings; the rule list below it
 * shows the result and edits land as overrides on top. Custom profiles are
 * stored in the same `keybindings.json`, so anything created here can equally
 * be hand-edited in the file.
 */
import { useAtomValue } from "@effect/atom-react";
import type { KeybindingProfileDescriptor } from "@t3tools/contracts";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useMemo, useState } from "react";

import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

import {
  primaryServerActiveKeybindingProfileAtom,
  primaryServerKeybindingProfilesAtom,
  serverEnvironment,
} from "../../state/server";
import { usePrimaryEnvironment } from "../../state/environments";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { toastManager } from "../ui/toast";
import { searchableSetting } from "./settingsSearch";
import { SettingsSection } from "./settingsLayout";

/** Profile ids are file-facing, so keep them to the slug shape the schema allows. */
export function keybindingProfileIdFromName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

function describeProfile(profile: KeybindingProfileDescriptor): string {
  if (profile.builtIn) return "Built-in";
  return profile.extends ? `Custom, extends ${profile.extends}` : "Custom";
}

export function KeybindingProfileSection() {
  const profiles = useAtomValue(primaryServerKeybindingProfilesAtom);
  const activeProfileId = useAtomValue(primaryServerActiveKeybindingProfileAtom);
  const primaryEnvironment = usePrimaryEnvironment();
  const setProfile = useAtomCommand(serverEnvironment.setKeybindingProfile, {
    reportFailure: false,
  });
  const upsertProfile = useAtomCommand(serverEnvironment.upsertKeybindingProfile, {
    reportFailure: false,
  });
  const removeProfile = useAtomCommand(serverEnvironment.removeKeybindingProfile, {
    reportFailure: false,
  });

  const [isCreating, setIsCreating] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  const activeProfile = useMemo(
    () => profiles.find((profile) => profile.id === activeProfileId) ?? null,
    [activeProfileId, profiles],
  );

  const draftId = keybindingProfileIdFromName(draftName);
  const draftIdTaken = profiles.some((profile) => profile.id === draftId);

  type ProfileCommandResult = Awaited<ReturnType<typeof setProfile>>;

  /** Reports the server's own reason for a rejected profile change. */
  const runProfileCommand = async (
    action: (
      environmentId: NonNullable<typeof primaryEnvironment>["environmentId"],
    ) => Promise<ProfileCommandResult>,
    failureMessage: string,
  ): Promise<boolean> => {
    if (!primaryEnvironment) return false;
    setIsBusy(true);
    try {
      const result = await action(primaryEnvironment.environmentId);
      if (result._tag === "Success") return true;
      if (isAtomCommandInterrupted(result)) return false;
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        title: failureMessage,
        description: error instanceof Error ? error.message : undefined,
        type: "error",
      });
      return false;
    } finally {
      setIsBusy(false);
    }
  };

  const handleSelect = (nextProfileId: string) => {
    if (nextProfileId === activeProfileId) return;
    void runProfileCommand(
      (environmentId) => setProfile({ environmentId, input: { profileId: nextProfileId } }),
      "Could not switch keybinding profile",
    );
  };

  const handleCreate = () => {
    if (!draftId || draftIdTaken) return;
    void runProfileCommand(
      (environmentId) =>
        upsertProfile({
          environmentId,
          input: {
            profile: {
              id: draftId,
              name: draftName.trim(),
              // New profiles start from whatever is active, which is what makes
              // "switch to emacs, then tweak" the obvious path.
              extends: activeProfileId,
              keybindings: [],
            },
            activate: true,
          },
        }),
      "Could not create keybinding profile",
    ).then((created) => {
      if (!created) return;
      setDraftName("");
      setIsCreating(false);
    });
  };

  const handleRemove = (profileId: string) => {
    void runProfileCommand(
      (environmentId) => removeProfile({ environmentId, input: { profileId } }),
      "Could not delete keybinding profile",
    );
  };

  return (
    <SettingsSection {...searchableSetting("keybinding-profile")}>
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Select value={activeProfileId} onValueChange={(value) => value && handleSelect(value)}>
            <SelectTrigger size="compact" className="min-w-56 flex-1" disabled={isBusy}>
              <SelectValue placeholder="Profile" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {profiles.map((profile) => (
                <SelectItem key={profile.id} value={profile.id}>
                  <span className="flex w-full items-center justify-between gap-3">
                    <span className="truncate">{profile.name}</span>
                    <span className="shrink-0 text-muted-foreground text-xs">
                      {describeProfile(profile)}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {activeProfile && !activeProfile.builtIn ? (
            <Button
              type="button"
              size="icon-micro"
              variant="ghost-muted"
              disabled={isBusy}
              onClick={() => handleRemove(activeProfile.id)}
              aria-label={`Delete ${activeProfile.name} profile`}
            >
              <Trash2Icon className="size-3" />
            </Button>
          ) : null}

          {isCreating ? null : (
            <Button
              type="button"
              size="icon-micro"
              variant="ghost-muted"
              disabled={isBusy}
              onClick={() => setIsCreating(true)}
              aria-label="Add keybinding profile"
            >
              <PlusIcon className="size-3" />
            </Button>
          )}
        </div>

        <p className="text-muted-foreground text-xs">
          {activeProfileId === "emacs"
            ? "Emacs motion, kill ring, and case commands apply inside text fields. Terminals keep their own key handling."
            : "Text fields use their native behaviour. Switch to Emacs for readline-style editing."}
        </p>

        {isCreating ? (
          <div className="flex items-center gap-2">
            <Input
              size="compact"
              value={draftName}
              placeholder={`Name (extends ${activeProfileId})`}
              aria-label="New profile name"
              onValueChange={setDraftName}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleCreate();
                if (event.key === "Escape") {
                  setIsCreating(false);
                  setDraftName("");
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              disabled={isBusy || !draftId || draftIdTaken}
              onClick={handleCreate}
            >
              Create
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost-muted"
              disabled={isBusy}
              onClick={() => {
                setIsCreating(false);
                setDraftName("");
              }}
            >
              Cancel
            </Button>
          </div>
        ) : null}

        {isCreating && draftIdTaken ? (
          <p className="text-destructive text-xs">A profile named “{draftId}” already exists.</p>
        ) : null}
      </div>
    </SettingsSection>
  );
}
