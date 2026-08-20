/**
 * Mounts the native-field text-editing keymap for the lifetime of the app.
 *
 * The listener reads keybindings through a ref so a profile change takes effect
 * without tearing down and re-attaching the window listeners on every update.
 */
import { useAtomValue } from "@effect/atom-react";
import { useEffect, useRef } from "react";

import { primaryServerKeybindingsAtom } from "../state/server";
import { installTextEditingKeymap } from "./install";

export function useTextEditingKeymap(): void {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const keybindingsRef = useRef(keybindings);
  keybindingsRef.current = keybindings;

  useEffect(() => installTextEditingKeymap({ getKeybindings: () => keybindingsRef.current }), []);
}
