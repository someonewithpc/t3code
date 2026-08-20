/**
 * Routes text-editing keybindings into the composer.
 *
 * Lexical owns its own key pipeline, so the window-level handler that serves
 * native inputs deliberately skips the composer and this plugin takes over.
 * Registered at critical priority so a profile's editing commands resolve
 * before the composer's own arrow and newline handling.
 */
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { isTextEditKeybindingCommand, type ResolvedKeybindingsConfig } from "@t3tools/contracts";
import { COMMAND_PRIORITY_CRITICAL, KEY_DOWN_COMMAND } from "lexical";
import { useEffect } from "react";

import { resolveShortcutCommand } from "../keybindings";
import { applyComposerTextEditCommand } from "../textEditing/composer";

export function ComposerTextEditingPlugin({
  keybindings,
}: {
  keybindings: ResolvedKeybindingsConfig;
}) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    return editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event: KeyboardEvent) => {
        if (event.defaultPrevented) return false;

        const command = resolveShortcutCommand(event, keybindings, {
          context: { editableFocus: true, composerFocus: true },
        });
        if (!command || !isTextEditKeybindingCommand(command)) return false;
        if (!applyComposerTextEditCommand(editor, command)) return false;

        event.preventDefault();
        event.stopPropagation();
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
  }, [editor, keybindings]);

  return null;
}
