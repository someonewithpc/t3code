import type { CutEntry } from "./surface";

/**
 * Cuts and copies also go to the system clipboard, and a paste first takes
 * whatever another app (or the page's own copy) put there since, as Emacs does
 * with `select-enable-clipboard`.
 */
let lastWritten: string | null = null;

export function writeSystemClipboard(entry: CutEntry): void {
  lastWritten = entry.text;
  const clipboard = navigator.clipboard;
  if (!clipboard) return;
  const html = entry.data.get("text/html");
  const written =
    html !== undefined &&
    typeof clipboard.write === "function" &&
    typeof ClipboardItem !== "undefined"
      ? clipboard.write([
          new ClipboardItem({
            "text/plain": new Blob([entry.text], { type: "text/plain" }),
            "text/html": new Blob([html], { type: "text/html" }),
          }),
        ])
      : clipboard.writeText(entry.text);
  void written.catch(() => undefined);
}

async function readEntry(clipboard: Clipboard): Promise<CutEntry | null> {
  if (typeof clipboard.read !== "function") {
    const text = await clipboard.readText();
    return { text, data: new Map() };
  }
  for (const item of await clipboard.read()) {
    if (!item.types.includes("text/plain")) continue;
    const text = await (await item.getType("text/plain")).text();
    const data = new Map<string, string>();
    if (item.types.includes("text/html")) {
      data.set("text/html", await (await item.getType("text/html")).text());
    }
    return { text, data };
  }
  return null;
}

/** The clipboard's text when it changed since the last cut or copy here, or null. */
export async function readNewSystemClipboard(): Promise<CutEntry | null> {
  const clipboard = navigator.clipboard;
  if (!clipboard) return null;
  try {
    const entry = await readEntry(clipboard);
    if (!entry || entry.text.length === 0 || entry.text === lastWritten) return null;
    lastWritten = entry.text;
    return entry;
  } catch {
    // Denied or unfocused: paste from the ring alone.
    return null;
  }
}
