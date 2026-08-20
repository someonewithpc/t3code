import { describe, expect, it } from "vite-plus/test";
import { isTextEditKeybindingCommand } from "@t3tools/contracts";
import {
  compileResolvedKeybindingsConfig,
  resolveKeybindingProfile,
} from "@t3tools/shared/keybindings";

import { resolveShortcutCommand, type ShortcutEventLike } from "../keybindings";

const profile = (profileId: string) =>
  compileResolvedKeybindingsConfig(resolveKeybindingProfile({ profileId }).keybindings);

const EMACS = profile("emacs");
const DEFAULT = profile("default");

const event = (overrides: Partial<ShortcutEventLike> & { key: string }): ShortcutEventLike => ({
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...overrides,
});

const IN_FIELD = { editableFocus: true, textInputFocus: true };
const IN_COMPOSER = { editableFocus: true, composerFocus: true };

const resolve = (
  keybindings: typeof EMACS,
  keyEvent: ShortcutEventLike,
  context: Record<string, boolean>,
  platform = "Linux",
) => resolveShortcutCommand(keyEvent, keybindings, { platform, context });

describe("emacs profile in a focused text field", () => {
  it("gives editing commands the ctrl chords the app also uses", () => {
    expect(resolve(EMACS, event({ key: "k", ctrlKey: true }), IN_FIELD)).toBe("textEdit.killLine");
    expect(resolve(EMACS, event({ key: "a", ctrlKey: true }), IN_FIELD)).toBe(
      "textEdit.moveLineStart",
    );
    expect(resolve(EMACS, event({ key: "e", ctrlKey: true }), IN_FIELD)).toBe(
      "textEdit.moveLineEnd",
    );
    expect(resolve(EMACS, event({ key: "y", ctrlKey: true }), IN_FIELD)).toBe("textEdit.yank");
  });

  it("hands the same chords back to the app once focus leaves the field", () => {
    expect(resolve(EMACS, event({ key: "k", ctrlKey: true }), {})).toBe("commandPalette.toggle");
    expect(resolve(EMACS, event({ key: "p", ctrlKey: true }), {})).toBe("filePicker.toggle");
    expect(resolve(EMACS, event({ key: "p", ctrlKey: true }), IN_FIELD)).toBe(
      "textEdit.moveLineUp",
    );
  });

  it("keeps the command palette reachable while typing, via M-x", () => {
    expect(resolve(EMACS, event({ key: "x", altKey: true }), IN_FIELD)).toBe(
      "commandPalette.toggle",
    );
    expect(resolve(EMACS, event({ key: "x", altKey: true }), {})).toBe("commandPalette.toggle");
  });

  it("leaves the mac command key to the app, since mod is meta there", () => {
    expect(resolve(EMACS, event({ key: "k", metaKey: true }), IN_FIELD, "MacIntel")).toBe(
      "commandPalette.toggle",
    );
    expect(resolve(EMACS, event({ key: "k", ctrlKey: true }), IN_FIELD, "MacIntel")).toBe(
      "textEdit.killLine",
    );
  });

  it("applies in the composer as well as native fields", () => {
    expect(resolve(EMACS, event({ key: "k", ctrlKey: true }), IN_COMPOSER)).toBe(
      "textEdit.killLine",
    );
    expect(resolve(EMACS, event({ key: "j", ctrlKey: true }), IN_COMPOSER)).toBe(
      "textEdit.newline",
    );
  });

  it("does not claim chords in the terminal, which runs its own readline", () => {
    // The terminal is never an editable surface, so no editing rule matches.
    const command = resolve(EMACS, event({ key: "k", ctrlKey: true }), { terminalFocus: true });
    expect(command === null || !isTextEditKeybindingCommand(command)).toBe(true);
  });
});

describe("default profile", () => {
  it("binds no editing commands, leaving native behaviour alone", () => {
    expect(resolve(DEFAULT, event({ key: "k", ctrlKey: true }), IN_FIELD)).toBe(
      "commandPalette.toggle",
    );
    expect(resolve(DEFAULT, event({ key: "a", ctrlKey: true }), IN_FIELD)).toBeNull();
    expect(
      DEFAULT.some((binding) => isTextEditKeybindingCommand(binding.command)),
    ).toBe(false);
  });
});
