/**
 * Text-editing commands for the Lexical composer.
 *
 * The composer holds decorator nodes (file mentions, skill chips), so flat
 * offsets into its text do not map back onto the document. Commands are
 * therefore expressed with Lexical's own selection primitives rather than
 * through the offset-based engine the native fields use. The kill ring is
 * still shared, so a kill here yanks into a settings field and back.
 */
import type { TextEditKeybindingCommand } from "@t3tools/contracts";
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  REDO_COMMAND,
  UNDO_COMMAND,
  type LexicalEditor,
  type RangeSelection,
} from "lexical";
import {
  backwardWordIndex,
  forwardWordIndex,
  MAX_KILL_RING_ENTRIES,
} from "@t3tools/shared/textEditing";

import { breakKillSequence, getKillRing, setKillRing } from "./killRing";

/** Whether the mark is set, which turns motions into region extensions. */
const activeMarks = new WeakSet<LexicalEditor>();

type Granularity = "character" | "word" | "lineboundary";

function move(selection: RangeSelection, editor: LexicalEditor, backward: boolean, granularity: Granularity): void {
  selection.modify(activeMarks.has(editor) ? "extend" : "move", backward, granularity);
}

function pushKill(text: string, direction: "forward" | "backward"): void {
  if (text.length === 0) return;
  const killRing = getKillRing();
  const [newest, ...rest] = killRing.entries;
  const entries =
    killRing.lastKill !== null && newest !== undefined
      ? [direction === "forward" ? newest + text : text + newest, ...rest]
      : [text, ...killRing.entries];
  setKillRing({
    entries: entries.slice(0, MAX_KILL_RING_ENTRIES),
    lastKill: direction,
    lastYank: null,
  });
}

function saveKill(text: string): void {
  if (text.length === 0) return;
  const killRing = getKillRing();
  setKillRing({
    entries: [text, ...killRing.entries].slice(0, MAX_KILL_RING_ENTRIES),
    lastKill: null,
    lastYank: null,
  });
}

/** Extends the selection and removes what it covers, returning the text. */
function extendAndKill(
  selection: RangeSelection,
  backward: boolean,
  granularity: Granularity,
): string {
  selection.modify("extend", backward, granularity);
  const text = selection.getTextContent();
  if (text.length === 0) return "";
  selection.removeText();
  return text;
}

/**
 * Vertical motion has no Lexical granularity, so it goes through the DOM
 * selection; Lexical picks the change up from `selectionchange`.
 */
function moveByLine(editor: LexicalEditor, backward: boolean): boolean {
  const domSelection = window.getSelection();
  if (!domSelection || typeof domSelection.modify !== "function") return false;
  domSelection.modify(
    activeMarks.has(editor) ? "extend" : "move",
    backward ? "backward" : "forward",
    "line",
  );
  return true;
}

function transformWord(selection: RangeSelection, transform: (word: string) => string): boolean {
  selection.modify("extend", false, "word");
  const text = selection.getTextContent();
  if (text.length === 0) return false;
  selection.insertText(transform(text));
  return true;
}

function capitalize(source: string): string {
  const match = /[\p{L}\p{N}_]/u.exec(source);
  if (!match || match.index === undefined) return source;
  return (
    source.slice(0, match.index) +
    source.charAt(match.index).toUpperCase() +
    source.slice(match.index + 1).toLowerCase()
  );
}

/**
 * Runs one command against the composer. Returns false when it does not apply,
 * leaving the key to Lexical's own handling.
 */
export function applyComposerTextEditCommand(
  editor: LexicalEditor,
  command: TextEditKeybindingCommand,
): boolean {
  let handled = false;

  // Vertical motion and history are not selection edits, so they run outside
  // the update block.
  if (command === "textEdit.moveLineUp") return moveByLine(editor, true);
  if (command === "textEdit.moveLineDown") return moveByLine(editor, false);
  if (command === "textEdit.undo" || command === "textEdit.redo") {
    editor.dispatchCommand(command === "textEdit.undo" ? UNDO_COMMAND : REDO_COMMAND, undefined);
    activeMarks.delete(editor);
    breakKillSequence();
    return true;
  }

  editor.update(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return;

    switch (command) {
      case "textEdit.moveCharBackward":
        move(selection, editor, true, "character");
        break;
      case "textEdit.moveCharForward":
        move(selection, editor, false, "character");
        break;
      case "textEdit.moveWordBackward":
        move(selection, editor, true, "word");
        break;
      case "textEdit.moveWordForward":
        move(selection, editor, false, "word");
        break;
      case "textEdit.moveLineStart":
        move(selection, editor, true, "lineboundary");
        break;
      case "textEdit.moveLineEnd":
        move(selection, editor, false, "lineboundary");
        break;
      case "textEdit.moveBufferStart":
        $getRoot().selectStart();
        break;
      case "textEdit.moveBufferEnd":
        $getRoot().selectEnd();
        break;

      case "textEdit.deleteCharBackward":
        selection.deleteCharacter(true);
        break;
      case "textEdit.deleteCharForward":
        selection.deleteCharacter(false);
        break;
      case "textEdit.deleteWordBackward":
        pushKill(extendAndKill(selection, true, "word"), "backward");
        break;
      case "textEdit.deleteWordForward":
        pushKill(extendAndKill(selection, false, "word"), "forward");
        break;

      case "textEdit.killLine": {
        selection.modify("extend", false, "lineboundary");
        // Nothing left on this line: take the break to the next one instead.
        if (selection.getTextContent().length === 0) {
          selection.modify("extend", false, "character");
        }
        const text = selection.getTextContent();
        if (text.length === 0) {
          handled = false;
          return;
        }
        selection.removeText();
        pushKill(text, "forward");
        break;
      }
      case "textEdit.killLineBackward":
        pushKill(extendAndKill(selection, true, "lineboundary"), "backward");
        break;
      case "textEdit.killRegion": {
        const text = selection.getTextContent();
        if (text.length === 0) {
          handled = false;
          return;
        }
        selection.removeText();
        saveKill(text);
        break;
      }
      case "textEdit.copyRegion": {
        const text = selection.getTextContent();
        if (text.length === 0) {
          handled = false;
          return;
        }
        saveKill(text);
        break;
      }

      case "textEdit.yank": {
        const text = getKillRing().entries[0];
        if (text === undefined || text.length === 0) {
          handled = false;
          return;
        }
        selection.insertText(text);
        setKillRing({ ...getKillRing(), lastKill: null, lastYank: { start: 0, end: text.length, index: 0 } });
        break;
      }
      case "textEdit.yankPop": {
        const killRing = getKillRing();
        const lastYank = killRing.lastYank;
        if (!lastYank || killRing.entries.length < 2) {
          handled = false;
          return;
        }
        const index = (lastYank.index + 1) % killRing.entries.length;
        const next = killRing.entries[index];
        if (next === undefined) {
          handled = false;
          return;
        }
        // Reselect what the previous yank inserted, then replace it.
        const previousLength = lastYank.end - lastYank.start;
        for (let step = 0; step < previousLength; step += 1) {
          selection.modify("extend", true, "character");
        }
        selection.insertText(next);
        setKillRing({
          ...killRing,
          lastKill: null,
          lastYank: { start: 0, end: next.length, index },
        });
        break;
      }

      case "textEdit.setMark":
        activeMarks.add(editor);
        break;
      case "textEdit.cancel":
        activeMarks.delete(editor);
        selection.modify("move", false, "character");
        selection.modify("move", true, "character");
        break;

      case "textEdit.transposeChars": {
        selection.modify("move", false, "character");
        selection.modify("extend", true, "character");
        selection.modify("extend", true, "character");
        const text = selection.getTextContent();
        if (text.length !== 2) {
          handled = false;
          return;
        }
        selection.insertText(`${text[1] ?? ""}${text[0] ?? ""}`);
        break;
      }
      case "textEdit.transposeWords": {
        selection.modify("move", false, "word");
        selection.modify("extend", true, "word");
        selection.modify("extend", true, "word");
        const text = selection.getTextContent();
        const firstEnd = forwardWordIndex(text, 0);
        const secondStart = backwardWordIndex(text, text.length);
        if (firstEnd === 0 || secondStart >= text.length || firstEnd > secondStart) {
          handled = false;
          return;
        }
        const first = text.slice(0, firstEnd);
        const between = text.slice(firstEnd, secondStart);
        const second = text.slice(secondStart);
        selection.insertText(`${second}${between}${first}`);
        break;
      }

      case "textEdit.upcaseWord":
        if (!transformWord(selection, (word) => word.toUpperCase())) {
          handled = false;
          return;
        }
        break;
      case "textEdit.downcaseWord":
        if (!transformWord(selection, (word) => word.toLowerCase())) {
          handled = false;
          return;
        }
        break;
      case "textEdit.capitalizeWord":
        if (!transformWord(selection, capitalize)) {
          handled = false;
          return;
        }
        break;

      case "textEdit.newline":
        selection.insertLineBreak(false);
        break;
      case "textEdit.selectAll": {
        const root = $getRoot();
        root.select(0, root.getChildrenSize());
        break;
      }

      default:
        handled = false;
        return;
    }

    handled = true;
  });

  if (!handled) return false;

  // Consecutive kills accumulate into one ring entry; anything else ends the run.
  const isKill =
    command.startsWith("textEdit.kill") || command.startsWith("textEdit.deleteWord");
  if (!isKill) breakKillSequence();

  // Motions extend the region while the mark is set; anything else drops it.
  const keepsMark = command === "textEdit.setMark" || command.startsWith("textEdit.move");
  if (!keepsMark) activeMarks.delete(editor);

  return true;
}
