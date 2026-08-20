/**
 * textEditing - Editing semantics for the text-field keymap layer.
 *
 * Pure and DOM-free: it takes a flat buffer plus the current kill ring and
 * returns the edit to apply. The web client has two adapters over this — one
 * for native `input`/`textarea`, one for the Lexical composer — so both surfaces
 * agree on what `ctrl+k` means without either owning the rules.
 *
 * @module textEditing
 */
import type { TextEditKeybindingCommand } from "@t3tools/contracts";

/**
 * A text field flattened to what editing cares about. `point` is the caret (the
 * focus end of a selection); `mark` is the emacs mark, or null when unset.
 */
export interface TextBuffer {
  readonly value: string;
  readonly point: number;
  readonly mark: number | null;
}

/**
 * Newest entry first. `lastKill` records whether the previous command was a
 * kill and in which direction, because consecutive kills accumulate into one
 * ring entry rather than pushing a new one.
 */
export interface KillRingState {
  readonly entries: ReadonlyArray<string>;
  readonly lastKill: "forward" | "backward" | null;
  /** Range produced by the last yank, which is what yank-pop replaces. */
  readonly lastYank: { readonly start: number; readonly end: number; readonly index: number } | null;
}

export const EMPTY_KILL_RING: KillRingState = {
  entries: [],
  lastKill: null,
  lastYank: null,
};

export const MAX_KILL_RING_ENTRIES = 60;

export interface TextEditOutcome {
  /** Value change to apply, or null for a pure selection move. */
  readonly edit: { readonly start: number; readonly end: number; readonly text: string } | null;
  /** Caret position after the edit, in post-edit coordinates. */
  readonly point: number;
  readonly mark: number | null;
  readonly killRing: KillRingState;
  /** Text that should also reach the system clipboard, if any. */
  readonly clipboard: string | null;
  /** Commands better served by the platform's own implementation. */
  readonly native: "undo" | "redo" | "selectAll" | null;
}

const WORD_CHARACTER = /[\p{L}\p{N}_]/u;

function isWordCharacter(character: string | undefined): boolean {
  return character !== undefined && WORD_CHARACTER.test(character);
}

export function forwardWordIndex(value: string, from: number): number {
  let index = Math.min(Math.max(from, 0), value.length);
  while (index < value.length && !isWordCharacter(value[index])) index += 1;
  while (index < value.length && isWordCharacter(value[index])) index += 1;
  return index;
}

export function backwardWordIndex(value: string, from: number): number {
  let index = Math.min(Math.max(from, 0), value.length);
  while (index > 0 && !isWordCharacter(value[index - 1])) index -= 1;
  while (index > 0 && isWordCharacter(value[index - 1])) index -= 1;
  return index;
}

export function lineStartIndex(value: string, from: number): number {
  const index = value.lastIndexOf("\n", Math.max(from - 1, 0));
  return index === -1 || from === 0 ? 0 : index + 1;
}

export function lineEndIndex(value: string, from: number): number {
  const index = value.indexOf("\n", from);
  return index === -1 ? value.length : index;
}

/**
 * Same column on the neighbouring line, clamped to that line's length — the
 * behaviour `ctrl+p`/`ctrl+n` need in a multi-line field.
 */
function verticalIndex(value: string, from: number, direction: -1 | 1): number | null {
  const start = lineStartIndex(value, from);
  const column = from - start;
  if (direction === -1) {
    if (start === 0) return null;
    const previousStart = lineStartIndex(value, start - 1);
    return Math.min(previousStart + column, start - 1);
  }
  const end = lineEndIndex(value, from);
  if (end === value.length) return null;
  const nextEnd = lineEndIndex(value, end + 1);
  return Math.min(end + 1 + column, nextEnd);
}

function pushKill(
  killRing: KillRingState,
  text: string,
  direction: "forward" | "backward",
): KillRingState {
  if (text.length === 0) return killRing;
  const [newest, ...rest] = killRing.entries;
  // Consecutive kills in the same direction grow one entry, so `ctrl+k ctrl+k`
  // yanks back both lines the way it does in emacs.
  const entries =
    killRing.lastKill !== null && newest !== undefined
      ? [direction === "forward" ? newest + text : text + newest, ...rest]
      : [text, ...killRing.entries];
  return {
    entries: entries.slice(0, MAX_KILL_RING_ENTRIES),
    lastKill: direction,
    lastYank: null,
  };
}

function saveToKillRing(killRing: KillRingState, text: string): KillRingState {
  if (text.length === 0) return killRing;
  return {
    entries: [text, ...killRing.entries].slice(0, MAX_KILL_RING_ENTRIES),
    lastKill: null,
    lastYank: null,
  };
}

/** The active region: the mark when set, otherwise an existing selection. */
function regionRange(
  buffer: TextBuffer,
  selectionStart: number,
  selectionEnd: number,
): { start: number; end: number } | null {
  if (buffer.mark !== null) {
    return {
      start: Math.min(buffer.mark, buffer.point),
      end: Math.max(buffer.mark, buffer.point),
    };
  }
  if (selectionStart !== selectionEnd) {
    return { start: Math.min(selectionStart, selectionEnd), end: Math.max(selectionStart, selectionEnd) };
  }
  return null;
}

function motionOutcome(
  buffer: TextBuffer,
  killRing: KillRingState,
  point: number,
): TextEditOutcome {
  return {
    edit: null,
    point,
    // A live mark keeps extending the region as the caret moves.
    mark: buffer.mark,
    killRing: { ...killRing, lastKill: null, lastYank: null },
    clipboard: null,
    native: null,
  };
}

function editOutcome(input: {
  start: number;
  end: number;
  text: string;
  point: number;
  killRing: KillRingState;
  clipboard?: string | null;
  mark?: number | null;
}): TextEditOutcome {
  return {
    edit: { start: input.start, end: input.end, text: input.text },
    point: input.point,
    mark: input.mark ?? null,
    killRing: input.killRing,
    clipboard: input.clipboard ?? null,
    native: null,
  };
}

export interface ApplyTextEditCommandInput {
  readonly command: TextEditKeybindingCommand;
  readonly buffer: TextBuffer;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  readonly killRing: KillRingState;
  /** False for single-line fields, which suppresses vertical motion and newlines. */
  readonly multiline: boolean;
}

/**
 * Resolves one command against the buffer. Returns null when the command has
 * nothing to do here, which the caller treats as "let the browser handle it".
 */
export function applyTextEditCommand(
  input: ApplyTextEditCommandInput,
): TextEditOutcome | null {
  const { buffer, killRing, multiline, selectionStart, selectionEnd } = input;
  const { value, point } = buffer;
  const region = regionRange(buffer, selectionStart, selectionEnd);

  switch (input.command) {
    case "textEdit.moveCharBackward":
      return motionOutcome(buffer, killRing, Math.max(point - 1, 0));
    case "textEdit.moveCharForward":
      return motionOutcome(buffer, killRing, Math.min(point + 1, value.length));
    case "textEdit.moveWordBackward":
      return motionOutcome(buffer, killRing, backwardWordIndex(value, point));
    case "textEdit.moveWordForward":
      return motionOutcome(buffer, killRing, forwardWordIndex(value, point));
    case "textEdit.moveLineStart":
      return motionOutcome(buffer, killRing, lineStartIndex(value, point));
    case "textEdit.moveLineEnd":
      return motionOutcome(buffer, killRing, lineEndIndex(value, point));
    case "textEdit.moveLineUp": {
      if (!multiline) return null;
      const next = verticalIndex(value, point, -1);
      return next === null ? null : motionOutcome(buffer, killRing, next);
    }
    case "textEdit.moveLineDown": {
      if (!multiline) return null;
      const next = verticalIndex(value, point, 1);
      return next === null ? null : motionOutcome(buffer, killRing, next);
    }
    case "textEdit.moveBufferStart":
      return motionOutcome(buffer, killRing, 0);
    case "textEdit.moveBufferEnd":
      return motionOutcome(buffer, killRing, value.length);

    case "textEdit.deleteCharBackward": {
      if (region) {
        return editOutcome({ ...region, text: "", point: region.start, killRing });
      }
      if (point === 0) return null;
      return editOutcome({ start: point - 1, end: point, text: "", point: point - 1, killRing });
    }
    case "textEdit.deleteCharForward": {
      if (region) {
        return editOutcome({ ...region, text: "", point: region.start, killRing });
      }
      if (point === value.length) return null;
      return editOutcome({ start: point, end: point + 1, text: "", point, killRing });
    }
    case "textEdit.deleteWordBackward": {
      const start = backwardWordIndex(value, point);
      if (start === point) return null;
      return editOutcome({
        start,
        end: point,
        text: "",
        point: start,
        killRing: pushKill(killRing, value.slice(start, point), "backward"),
      });
    }
    case "textEdit.deleteWordForward": {
      const end = forwardWordIndex(value, point);
      if (end === point) return null;
      return editOutcome({
        start: point,
        end,
        text: "",
        point,
        killRing: pushKill(killRing, value.slice(point, end), "forward"),
      });
    }

    case "textEdit.killLine": {
      const end = lineEndIndex(value, point);
      // On an empty tail, `ctrl+k` swallows the newline instead of doing nothing.
      const killEnd = end === point ? Math.min(point + 1, value.length) : end;
      if (killEnd === point) return null;
      return editOutcome({
        start: point,
        end: killEnd,
        text: "",
        point,
        killRing: pushKill(killRing, value.slice(point, killEnd), "forward"),
        clipboard: value.slice(point, killEnd),
      });
    }
    case "textEdit.killLineBackward": {
      const start = lineStartIndex(value, point);
      if (start === point) return null;
      return editOutcome({
        start,
        end: point,
        text: "",
        point: start,
        killRing: pushKill(killRing, value.slice(start, point), "backward"),
        clipboard: value.slice(start, point),
      });
    }
    case "textEdit.killRegion": {
      if (!region || region.start === region.end) return null;
      const text = value.slice(region.start, region.end);
      return editOutcome({
        ...region,
        text: "",
        point: region.start,
        killRing: saveToKillRing(killRing, text),
        clipboard: text,
      });
    }
    case "textEdit.copyRegion": {
      if (!region || region.start === region.end) return null;
      const text = value.slice(region.start, region.end);
      return {
        edit: null,
        point: region.end,
        mark: null,
        killRing: saveToKillRing(killRing, text),
        clipboard: text,
        native: null,
      };
    }

    case "textEdit.yank": {
      const text = killRing.entries[0];
      if (text === undefined || text.length === 0) return null;
      const start = region?.start ?? point;
      const end = region?.end ?? point;
      return {
        edit: { start, end, text },
        point: start + text.length,
        mark: null,
        killRing: {
          ...killRing,
          lastKill: null,
          lastYank: { start, end: start + text.length, index: 0 },
        },
        clipboard: null,
        native: null,
      };
    }
    case "textEdit.yankPop": {
      const lastYank = killRing.lastYank;
      if (!lastYank || killRing.entries.length < 2) return null;
      const index = (lastYank.index + 1) % killRing.entries.length;
      const text = killRing.entries[index];
      if (text === undefined) return null;
      return {
        edit: { start: lastYank.start, end: lastYank.end, text },
        point: lastYank.start + text.length,
        mark: null,
        killRing: {
          ...killRing,
          lastKill: null,
          lastYank: { start: lastYank.start, end: lastYank.start + text.length, index },
        },
        clipboard: null,
        native: null,
      };
    }

    case "textEdit.setMark":
      return {
        edit: null,
        point,
        mark: point,
        killRing: { ...killRing, lastKill: null, lastYank: null },
        clipboard: null,
        native: null,
      };
    case "textEdit.cancel":
      return {
        edit: null,
        point,
        mark: null,
        killRing: { ...killRing, lastKill: null, lastYank: null },
        clipboard: null,
        native: null,
      };

    case "textEdit.transposeChars": {
      // At the end of a line emacs swaps the two characters behind point;
      // elsewhere it swaps across point and steps forward.
      const atEnd = point === lineEndIndex(value, point);
      const right = atEnd ? point : Math.min(point + 1, value.length);
      const left = right - 2;
      if (left < lineStartIndex(value, point) || right - left < 2) return null;
      const swapped = `${value[right - 1] ?? ""}${value[left] ?? ""}`;
      return editOutcome({ start: left, end: right, text: swapped, point: right, killRing });
    }
    case "textEdit.transposeWords": {
      const secondEnd = forwardWordIndex(value, point);
      const secondStart = backwardWordIndex(value, secondEnd);
      const firstEnd = wordEndBefore(value, secondStart);
      const firstStart = backwardWordIndex(value, firstEnd);
      if (firstStart === firstEnd || secondStart === secondEnd || firstEnd > secondStart) {
        return null;
      }
      const first = value.slice(firstStart, firstEnd);
      const between = value.slice(firstEnd, secondStart);
      const second = value.slice(secondStart, secondEnd);
      return editOutcome({
        start: firstStart,
        end: secondEnd,
        text: `${second}${between}${first}`,
        point: secondEnd,
        killRing,
      });
    }

    case "textEdit.upcaseWord":
    case "textEdit.downcaseWord":
    case "textEdit.capitalizeWord": {
      const end = forwardWordIndex(value, point);
      if (end === point) return null;
      const source = value.slice(point, end);
      const text =
        input.command === "textEdit.upcaseWord"
          ? source.toUpperCase()
          : input.command === "textEdit.downcaseWord"
            ? source.toLowerCase()
            : capitalizeWord(source);
      return editOutcome({ start: point, end, text, point: end, killRing });
    }

    case "textEdit.newline": {
      if (!multiline) return null;
      const start = region?.start ?? point;
      const end = region?.end ?? point;
      return editOutcome({ start, end, text: "\n", point: start + 1, killRing });
    }

    case "textEdit.undo":
      return { edit: null, point, mark: null, killRing, clipboard: null, native: "undo" };
    case "textEdit.redo":
      return { edit: null, point, mark: null, killRing, clipboard: null, native: "redo" };
    case "textEdit.selectAll":
      return { edit: null, point, mark: null, killRing, clipboard: null, native: "selectAll" };
  }
}

/** End of the word that precedes `index`, i.e. where the gap before it starts. */
function wordEndBefore(value: string, index: number): number {
  let cursor = index;
  while (cursor > 0 && !isWordCharacter(value[cursor - 1])) cursor -= 1;
  return cursor;
}

function capitalizeWord(source: string): string {
  const match = /[\p{L}\p{N}_]/u.exec(source);
  if (!match || match.index === undefined) return source;
  const head = source.slice(0, match.index);
  const first = source.charAt(match.index).toUpperCase();
  const rest = source.slice(match.index + 1).toLowerCase();
  return `${head}${first}${rest}`;
}
