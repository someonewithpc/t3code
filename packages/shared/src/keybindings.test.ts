import { describe, expect, it } from "vite-plus/test";
import type { KeybindingProfile, KeybindingRule } from "@t3tools/contracts";

import {
  DEFAULT_KEYBINDINGS,
  EMACS_TEXT_EDITING_KEYBINDINGS,
  keybindingProfileDescriptors,
  keybindingWhenSpecificity,
  mergeKeybindingLayer,
  parseKeybindingWhenExpression,
  resolveKeybindingProfile,
} from "./keybindings.js";

const specificity = (expression: string) =>
  keybindingWhenSpecificity(parseKeybindingWhenExpression(expression) ?? undefined);

const commandKeys = (rules: ReadonlyArray<{ key: string; command: string }>, command: string) =>
  rules.filter((rule) => rule.command === command).map((rule) => rule.key);

describe("keybindingWhenSpecificity", () => {
  it("ranks a positive focus assertion above a negated one", () => {
    expect(specificity("editableFocus")).toBeGreaterThan(specificity("!terminalFocus"));
  });

  it("ranks a focus assertion above a plain context flag", () => {
    expect(specificity("editableFocus")).toBeGreaterThan(specificity("modelPickerOpen"));
  });

  it("scores an absent clause lowest", () => {
    expect(keybindingWhenSpecificity(undefined)).toBe(0);
    expect(specificity("editableFocus")).toBeGreaterThan(0);
  });
});

describe("mergeKeybindingLayer", () => {
  it("lets a layer take over every rule bound to the same command", () => {
    const base: ReadonlyArray<KeybindingRule> = [
      { key: "mod+k", command: "commandPalette.toggle" },
      { key: "mod+b", command: "sidebar.toggle" },
    ];
    const merged = mergeKeybindingLayer(base, [
      { key: "alt+x", command: "commandPalette.toggle" },
    ]);
    expect(commandKeys(merged, "commandPalette.toggle")).toEqual(["alt+x"]);
    expect(commandKeys(merged, "sidebar.toggle")).toEqual(["mod+b"]);
  });
});

describe("resolveKeybindingProfile", () => {
  it("returns the stock rules for the default profile", () => {
    const resolved = resolveKeybindingProfile({ profileId: "default" });
    expect(resolved.keybindings).toEqual(DEFAULT_KEYBINDINGS);
    expect(resolved.unresolvedProfileId).toBeNull();
  });

  it("defaults to the default profile when none is named", () => {
    expect(resolveKeybindingProfile({}).profileId).toBe("default");
  });

  it("layers emacs text editing on top of the defaults", () => {
    const resolved = resolveKeybindingProfile({ profileId: "emacs" });
    for (const rule of EMACS_TEXT_EDITING_KEYBINDINGS) {
      expect(resolved.keybindings).toContainEqual(rule);
    }
    expect(commandKeys(resolved.keybindings, "sidebar.toggle")).toEqual(["mod+b"]);
  });

  it("keeps the command palette reachable on both mod+k and M-x under emacs", () => {
    const resolved = resolveKeybindingProfile({ profileId: "emacs" });
    expect(commandKeys(resolved.keybindings, "commandPalette.toggle").toSorted()).toEqual([
      "alt+x",
      "mod+k",
    ]);
  });

  it("follows a custom profile's extends chain", () => {
    const profiles: ReadonlyArray<KeybindingProfile> = [
      {
        id: "mine",
        name: "Mine",
        extends: "emacs",
        keybindings: [{ key: "ctrl+alt+b", command: "sidebar.toggle" }],
      },
    ];
    const resolved = resolveKeybindingProfile({ profileId: "mine", profiles });
    expect(commandKeys(resolved.keybindings, "sidebar.toggle")).toEqual(["ctrl+alt+b"]);
    expect(commandKeys(resolved.keybindings, "textEdit.killLine")).toEqual(["ctrl+k"]);
  });

  it("extends the default profile when a custom profile omits extends", () => {
    const profiles: ReadonlyArray<KeybindingProfile> = [
      { id: "mine", name: "Mine", keybindings: [] },
    ];
    const resolved = resolveKeybindingProfile({ profileId: "mine", profiles });
    expect(resolved.keybindings).toEqual(DEFAULT_KEYBINDINGS);
  });

  it("applies user overrides last", () => {
    const resolved = resolveKeybindingProfile({
      profileId: "emacs",
      overrides: [{ key: "ctrl+shift+k", command: "textEdit.killLine", when: "editableFocus" }],
    });
    expect(commandKeys(resolved.keybindings, "textEdit.killLine")).toEqual(["ctrl+shift+k"]);
  });

  it("falls back to the default profile when the named profile is missing", () => {
    const resolved = resolveKeybindingProfile({ profileId: "nope" });
    expect(resolved.profileId).toBe("default");
    expect(resolved.unresolvedProfileId).toBe("nope");
    expect(resolved.keybindings).toEqual(DEFAULT_KEYBINDINGS);
  });

  it("survives a cycle in the extends chain instead of hanging", () => {
    const profiles: ReadonlyArray<KeybindingProfile> = [
      { id: "a", name: "A", extends: "b", keybindings: [] },
      { id: "b", name: "B", extends: "a", keybindings: [] },
    ];
    const resolved = resolveKeybindingProfile({ profileId: "a", profiles });
    expect(resolved.unresolvedProfileId).toBe("a");
    expect(resolved.profileId).toBe("default");
  });

  it("does not let a custom profile shadow a built-in id", () => {
    const profiles: ReadonlyArray<KeybindingProfile> = [
      { id: "default", name: "Hijack", keybindings: [{ key: "ctrl+z", command: "sidebar.toggle" }] },
    ];
    const resolved = resolveKeybindingProfile({ profileId: "default", profiles });
    expect(resolved.keybindings).toEqual(DEFAULT_KEYBINDINGS);
  });
});

describe("keybindingProfileDescriptors", () => {
  it("lists built-ins first and marks custom profiles", () => {
    const descriptors = keybindingProfileDescriptors([
      { id: "mine", name: "Mine", extends: "emacs", keybindings: [] },
    ]);
    expect(descriptors.map((profile) => profile.id)).toEqual(["default", "emacs", "mine"]);
    expect(descriptors.map((profile) => profile.builtIn)).toEqual([true, true, false]);
  });
});
