import { describe, expect, it } from "vite-plus/test";

import {
  applyTextEditCommand,
  backwardWordIndex,
  EMPTY_KILL_RING,
  forwardWordIndex,
  type KillRingState,
  type TextEditOutcome,
} from "./textEditing.js";

function run(
  command: Parameters<typeof applyTextEditCommand>[0]["command"],
  options: {
    value: string;
    point: number;
    mark?: number | null;
    selectionStart?: number;
    selectionEnd?: number;
    killRing?: KillRingState;
    multiline?: boolean;
  },
): TextEditOutcome | null {
  return applyTextEditCommand({
    command,
    buffer: { value: options.value, point: options.point, mark: options.mark ?? null },
    selectionStart: options.selectionStart ?? options.point,
    selectionEnd: options.selectionEnd ?? options.point,
    killRing: options.killRing ?? EMPTY_KILL_RING,
    multiline: options.multiline ?? true,
  });
}

/** Applies an outcome's edit so assertions can read the resulting text. */
function applied(value: string, outcome: TextEditOutcome | null): string {
  if (!outcome?.edit) return value;
  return value.slice(0, outcome.edit.start) + outcome.edit.text + value.slice(outcome.edit.end);
}

describe("word motion", () => {
  it("moves across the run of word characters, skipping separators", () => {
    expect(forwardWordIndex("hello world", 0)).toBe(5);
    expect(forwardWordIndex("hello world", 5)).toBe(11);
    expect(backwardWordIndex("hello world", 11)).toBe(6);
    expect(backwardWordIndex("hello world", 6)).toBe(0);
  });
});

describe("line motion", () => {
  it("moves to the start and end of the current line only", () => {
    const value = "first\nsecond\nthird";
    expect(run("textEdit.moveLineStart", { value, point: 9 })?.point).toBe(6);
    expect(run("textEdit.moveLineEnd", { value, point: 9 })?.point).toBe(12);
  });

  it("keeps the column when moving between lines", () => {
    const value = "abcdef\nxy\nlonger";
    expect(run("textEdit.moveLineDown", { value, point: 3 })?.point).toBe(9);
    expect(run("textEdit.moveLineUp", { value, point: 13 })?.point).toBe(9);
  });

  it("declines vertical motion in a single-line field", () => {
    expect(run("textEdit.moveLineDown", { value: "abc", point: 0, multiline: false })).toBeNull();
  });
});

describe("kill and yank", () => {
  it("kills to end of line and yanks it back", () => {
    const killed = run("textEdit.killLine", { value: "hello world", point: 5 });
    expect(applied("hello world", killed)).toBe("hello");
    expect(killed?.killRing.entries[0]).toBe(" world");

    const yanked = run("textEdit.yank", {
      value: "hello",
      point: 5,
      killRing: killed?.killRing ?? EMPTY_KILL_RING,
    });
    expect(applied("hello", yanked)).toBe("hello world");
    expect(yanked?.point).toBe(11);
  });

  it("swallows the newline when the line tail is empty", () => {
    const outcome = run("textEdit.killLine", { value: "a\nb", point: 1 });
    expect(applied("a\nb", outcome)).toBe("ab");
    expect(outcome?.killRing.entries[0]).toBe("\n");
  });

  it("accumulates consecutive kills into one ring entry", () => {
    const first = run("textEdit.killLine", { value: "one\ntwo", point: 0 });
    const second = run("textEdit.killLine", {
      value: "\ntwo",
      point: 0,
      killRing: first?.killRing ?? EMPTY_KILL_RING,
    });
    expect(second?.killRing.entries[0]).toBe("one\n");
    expect(second?.killRing.entries).toHaveLength(1);
  });

  it("does not append once a non-kill command intervenes", () => {
    const killed = run("textEdit.killLine", { value: "one\ntwo", point: 0 });
    const moved = run("textEdit.moveCharForward", {
      value: "\ntwo",
      point: 0,
      killRing: killed?.killRing ?? EMPTY_KILL_RING,
    });
    const again = run("textEdit.killLine", {
      value: "\ntwo",
      point: 1,
      killRing: moved?.killRing ?? EMPTY_KILL_RING,
    });
    expect(again?.killRing.entries).toEqual(["two", "one"]);
  });

  it("cycles the ring with yank-pop, replacing the previous yank", () => {
    const killRing: KillRingState = {
      entries: ["newest", "older"],
      lastKill: null,
      lastYank: null,
    };
    const yanked = run("textEdit.yank", { value: "", point: 0, killRing });
    expect(applied("", yanked)).toBe("newest");

    const popped = run("textEdit.yankPop", {
      value: "newest",
      point: 6,
      killRing: yanked?.killRing ?? EMPTY_KILL_RING,
    });
    expect(applied("newest", popped)).toBe("older");
  });

  it("refuses yank-pop unless a yank came first", () => {
    const killRing: KillRingState = { entries: ["a", "b"], lastKill: null, lastYank: null };
    expect(run("textEdit.yankPop", { value: "", point: 0, killRing })).toBeNull();
  });
});

describe("region", () => {
  it("kills between the mark and point", () => {
    const outcome = run("textEdit.killRegion", { value: "hello world", point: 11, mark: 6 });
    expect(applied("hello world", outcome)).toBe("hello ");
    expect(outcome?.killRing.entries[0]).toBe("world");
    expect(outcome?.clipboard).toBe("world");
  });

  it("treats an existing selection as the region when no mark is set", () => {
    const outcome = run("textEdit.copyRegion", {
      value: "hello world",
      point: 5,
      selectionStart: 0,
      selectionEnd: 5,
    });
    expect(outcome?.killRing.entries[0]).toBe("hello");
    expect(outcome?.edit).toBeNull();
  });

  it("clears the mark on cancel", () => {
    expect(run("textEdit.cancel", { value: "abc", point: 1, mark: 0 })?.mark).toBeNull();
  });
});

describe("transpose", () => {
  it("swaps the characters around point and steps forward", () => {
    const outcome = run("textEdit.transposeChars", { value: "abcd", point: 1 });
    expect(applied("abcd", outcome)).toBe("bacd");
    expect(outcome?.point).toBe(2);
  });

  it("swaps the two trailing characters at end of line", () => {
    const outcome = run("textEdit.transposeChars", { value: "abcd", point: 4 });
    expect(applied("abcd", outcome)).toBe("abdc");
  });

  it("swaps the words around point, preserving the separator", () => {
    const outcome = run("textEdit.transposeWords", { value: "hello   world", point: 5 });
    expect(applied("hello   world", outcome)).toBe("world   hello");
  });
});

describe("case commands", () => {
  it("upcases, downcases, and capitalizes the word ahead of point", () => {
    expect(applied("hello world", run("textEdit.upcaseWord", { value: "hello world", point: 0 })))
      .toBe("HELLO world");
    expect(applied("HELLO world", run("textEdit.downcaseWord", { value: "HELLO world", point: 0 })))
      .toBe("hello world");
    expect(applied("hELLO world", run("textEdit.capitalizeWord", { value: "hELLO world", point: 0 })))
      .toBe("Hello world");
  });
});

describe("declining to act", () => {
  it("returns null at the buffer edges so the browser keeps its default", () => {
    expect(run("textEdit.deleteCharBackward", { value: "abc", point: 0 })).toBeNull();
    expect(run("textEdit.deleteCharForward", { value: "abc", point: 3 })).toBeNull();
    expect(run("textEdit.killLine", { value: "abc", point: 3 })).toBeNull();
  });

  it("delegates history and select-all to the platform", () => {
    expect(run("textEdit.undo", { value: "abc", point: 0 })?.native).toBe("undo");
    expect(run("textEdit.selectAll", { value: "abc", point: 0 })?.native).toBe("selectAll");
  });
});
