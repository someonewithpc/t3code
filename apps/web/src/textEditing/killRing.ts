/**
 * Kill ring and mark state for the text-editing keymap.
 *
 * Deliberately module-level: in emacs the kill ring spans buffers, so killing
 * in the composer and yanking into a settings field is the expected behaviour
 * rather than a leak. The mark is per element, since it is a position.
 */
import { EMPTY_KILL_RING, type KillRingState } from "@t3tools/shared/textEditing";

let killRing: KillRingState = EMPTY_KILL_RING;

export function getKillRing(): KillRingState {
  return killRing;
}

export function setKillRing(next: KillRingState): void {
  killRing = next;
}

/** Drops the yank/kill continuation flags without discarding the entries. */
export function breakKillSequence(): void {
  if (killRing.lastKill === null && killRing.lastYank === null) return;
  killRing = { ...killRing, lastKill: null, lastYank: null };
}

const marks = new WeakMap<object, number>();

export function getMark(owner: object): number | null {
  return marks.get(owner) ?? null;
}

export function setMark(owner: object, mark: number | null): void {
  if (mark === null) {
    marks.delete(owner);
    return;
  }
  marks.set(owner, mark);
}
