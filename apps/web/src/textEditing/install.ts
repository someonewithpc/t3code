/**
 * Installs the text-editing keymap for native `input` and `textarea` fields.
 *
 * Listens on the window in the capture phase so a profile's editing commands
 * resolve before the app's own shortcut listeners see the event — that is what
 * lets `ctrl+k` be kill-line while typing and the command palette elsewhere.
 * Only commands that actually did something stop the event; anything the
 * editing layer declines falls through to the browser untouched.
 *
 * The composer is a Lexical editor with its own command pipeline, so it is
 * handled by {@link ../components/ComposerTextEditingPlugin} instead.
 */
import { isTextEditKeybindingCommand, type ResolvedKeybindingsConfig } from "@t3tools/contracts";

import { resolveEditableTarget, editableFocusContextFor } from "../lib/editableFocus";
import { isPreviewFocused } from "../lib/previewFocus";
import { resolveShortcutCommand } from "../keybindings";
import { breakKillSequence, setMark } from "./killRing";
import { applyNativeTextEditCommand } from "./nativeInput";

export interface TextEditingKeymapOptions {
  readonly getKeybindings: () => ResolvedKeybindingsConfig;
}

export function installTextEditingKeymap(options: TextEditingKeymapOptions): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;

    const target = resolveEditableTarget(event.target);
    if (!target || target.kind !== "input") return;

    const command = resolveShortcutCommand(event, options.getKeybindings(), {
      context: {
        ...editableFocusContextFor(target),
        previewFocus: isPreviewFocused(),
      },
    });
    if (!command || !isTextEditKeybindingCommand(command)) return;

    if (!applyNativeTextEditCommand(target.element, command)) return;

    event.preventDefault();
    event.stopPropagation();
  };

  // Typing ordinary text ends a kill sequence and drops the mark, matching the
  // way emacs deactivates the region as soon as you insert something.
  const onBeforeInput = (event: Event) => {
    const target = resolveEditableTarget(event.target);
    if (!target || target.kind !== "input") return;
    breakKillSequence();
    setMark(target.element, null);
  };

  const onPointerDown = (event: Event) => {
    const target = resolveEditableTarget(event.target);
    if (!target || target.kind !== "input") return;
    setMark(target.element, null);
  };

  window.addEventListener("keydown", onKeyDown, { capture: true });
  window.addEventListener("beforeinput", onBeforeInput, { capture: true });
  window.addEventListener("pointerdown", onPointerDown, { capture: true });

  return () => {
    window.removeEventListener("keydown", onKeyDown, { capture: true });
    window.removeEventListener("beforeinput", onBeforeInput, { capture: true });
    window.removeEventListener("pointerdown", onPointerDown, { capture: true });
  };
}
