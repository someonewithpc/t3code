/**
 * Applies text-editing outcomes to a native `input` or `textarea`.
 *
 * Edits go through `execCommand("insertText")` where the browser allows it:
 * that keeps the field's own undo stack intact and produces the `input` event
 * React's controlled inputs listen for. The fallback path reproduces both by
 * hand.
 */
import { applyTextEditCommand, type TextEditOutcome } from "@t3tools/shared/textEditing";
import type { TextEditKeybindingCommand } from "@t3tools/contracts";

import { breakKillSequence, getKillRing, getMark, setKillRing, setMark } from "./killRing";

type NativeField = HTMLInputElement | HTMLTextAreaElement;

function nativeValueSetter(element: NativeField): ((value: string) => void) | null {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (!setter) return null;
  return (value: string) => setter.call(element, value);
}

function applyEdit(element: NativeField, edit: { start: number; end: number; text: string }): void {
  element.setSelectionRange(edit.start, edit.end);

  // `execCommand` is deprecated but remains the only way to edit a field
  // without throwing away its native undo history.
  const command = edit.text.length === 0 ? "delete" : "insertText";
  try {
    if (document.execCommand(command, false, edit.text)) return;
  } catch {
    // Falls through to the manual path below.
  }

  const nextValue =
    element.value.slice(0, edit.start) + edit.text + element.value.slice(edit.end);
  const setValue = nativeValueSetter(element);
  if (setValue) {
    setValue(nextValue);
  } else {
    element.value = nextValue;
  }
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function applySelection(element: NativeField, outcome: TextEditOutcome): void {
  if (outcome.mark !== null) {
    const start = Math.min(outcome.mark, outcome.point);
    const end = Math.max(outcome.mark, outcome.point);
    element.setSelectionRange(start, end, outcome.point < outcome.mark ? "backward" : "forward");
    return;
  }
  element.setSelectionRange(outcome.point, outcome.point);
}

function writeClipboard(text: string): void {
  // Best-effort: a denied clipboard permission must not break the edit itself.
  void navigator.clipboard?.writeText(text).catch(() => {});
}

/**
 * Runs one command against the field. Returns false when the command does not
 * apply here, leaving the event for the browser to handle.
 */
export function applyNativeTextEditCommand(
  element: NativeField,
  command: TextEditKeybindingCommand,
): boolean {
  const selectionStart = element.selectionStart ?? 0;
  const selectionEnd = element.selectionEnd ?? selectionStart;
  // The caret sits at whichever end of the selection the user extended toward.
  const point = element.selectionDirection === "backward" ? selectionStart : selectionEnd;
  const mark = getMark(element);

  const outcome = applyTextEditCommand({
    command,
    buffer: { value: element.value, point, mark },
    selectionStart,
    selectionEnd,
    killRing: getKillRing(),
    multiline: element instanceof HTMLTextAreaElement,
  });

  if (!outcome) return false;

  if (outcome.native) {
    if (outcome.native === "selectAll") {
      element.setSelectionRange(0, element.value.length);
      setMark(element, null);
      breakKillSequence();
      return true;
    }
    try {
      document.execCommand(outcome.native);
    } catch {
      return false;
    }
    setMark(element, null);
    breakKillSequence();
    return true;
  }

  if (outcome.edit) applyEdit(element, outcome.edit);
  applySelection(element, outcome);
  setMark(element, outcome.mark);
  setKillRing(outcome.killRing);
  if (outcome.clipboard !== null) writeClipboard(outcome.clipboard);
  return true;
}
