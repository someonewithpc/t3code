/**
 * Which text surface currently owns keyboard focus.
 *
 * Feeds the `editableFocus` / `textInputFocus` / `composerFocus` variables that
 * keybinding `when` clauses test, and hands the text-editing layer the element
 * it should act on. Only surfaces the app can actually drive count as editable —
 * a read-only contenteditable would otherwise claim shortcuts nothing handles.
 */

/** Input types that hold a caret in a run of text. */
const TEXT_INPUT_TYPES = new Set([
  "",
  "text",
  "search",
  "url",
  "email",
  "tel",
  "password",
]);

export const COMPOSER_EDITOR_ATTRIBUTE = "data-composer-editor";

export type EditableTarget =
  | {
      readonly kind: "input";
      readonly element: HTMLInputElement | HTMLTextAreaElement;
      readonly multiline: boolean;
    }
  | { readonly kind: "composer"; readonly element: HTMLElement };

function isEditableInput(element: Element): element is HTMLInputElement | HTMLTextAreaElement {
  if (element instanceof HTMLTextAreaElement) {
    return !element.disabled && !element.readOnly;
  }
  if (element instanceof HTMLInputElement) {
    return !element.disabled && !element.readOnly && TEXT_INPUT_TYPES.has(element.type);
  }
  return false;
}

/**
 * The terminal runs its own readline inside the shell, so keys typed there must
 * reach the pty untouched rather than being interpreted here.
 */
function isInsideTerminal(element: Element): boolean {
  return element.closest("[data-terminal-owner]") !== null;
}

export function resolveEditableTarget(node: EventTarget | null): EditableTarget | null {
  if (!(node instanceof Element)) return null;
  if (!node.isConnected) return null;
  if (isInsideTerminal(node)) return null;

  if (isEditableInput(node)) {
    return {
      kind: "input",
      element: node,
      multiline: node instanceof HTMLTextAreaElement,
    };
  }

  if (node instanceof HTMLElement && node.closest(`[${COMPOSER_EDITOR_ATTRIBUTE}]`)) {
    const editor = node.closest<HTMLElement>(`[${COMPOSER_EDITOR_ATTRIBUTE}]`);
    if (editor && editor.isContentEditable) {
      return { kind: "composer", element: editor };
    }
  }

  return null;
}

export function activeEditableTarget(): EditableTarget | null {
  return resolveEditableTarget(document.activeElement);
}

export interface EditableFocusContext {
  readonly editableFocus: boolean;
  readonly textInputFocus: boolean;
  readonly composerFocus: boolean;
}

const NO_EDITABLE_FOCUS: EditableFocusContext = {
  editableFocus: false,
  textInputFocus: false,
  composerFocus: false,
};

export function editableFocusContextFor(target: EditableTarget | null): EditableFocusContext {
  if (!target) return NO_EDITABLE_FOCUS;
  return {
    editableFocus: true,
    textInputFocus: target.kind === "input",
    composerFocus: target.kind === "composer",
  };
}

/** Focus flags for the currently focused element. */
export function editableFocusContext(): EditableFocusContext {
  return editableFocusContextFor(activeEditableTarget());
}
