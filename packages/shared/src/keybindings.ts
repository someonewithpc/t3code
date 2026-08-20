import {
  DEFAULT_KEYBINDING_PROFILE_ID,
  isBuiltInKeybindingProfileId,
  type KeybindingProfile,
  type KeybindingProfileDescriptor,
  type KeybindingProfileId,
  MAX_KEYBINDING_PROFILE_EXTENDS_DEPTH,
  type KeybindingRule,
  type KeybindingShortcut,
  type KeybindingWhenNode,
  MAX_KEYBINDINGS_COUNT,
  MAX_WHEN_EXPRESSION_DEPTH,
  MODEL_PICKER_JUMP_KEYBINDING_COMMANDS,
  type ResolvedKeybindingRule,
  type ResolvedKeybindingsConfig,
  THREAD_JUMP_KEYBINDING_COMMANDS,
} from "@t3tools/contracts";

type WhenToken =
  | { type: "identifier"; value: string }
  | { type: "not" }
  | { type: "and" }
  | { type: "or" }
  | { type: "lparen" }
  | { type: "rparen" };

/**
 * Rules that are on in every profile. This is the `default` profile, and the
 * base every built-in and custom profile extends unless it says otherwise.
 */
export const DEFAULT_KEYBINDINGS: ReadonlyArray<KeybindingRule> = [
  { key: "mod+b", command: "sidebar.toggle" },
  { key: "mod+j", command: "terminal.toggle" },
  { key: "mod+alt+b", command: "rightPanel.toggle" },
  { key: "mod+d", command: "terminal.split", when: "terminalFocus" },
  { key: "mod+shift+d", command: "terminal.splitVertical", when: "terminalFocus" },
  { key: "mod+n", command: "terminal.new", when: "terminalFocus" },
  { key: "mod+w", command: "terminal.close", when: "terminalFocus" },
  { key: "mod+d", command: "diff.toggle", when: "!terminalFocus" },
  { key: "mod+shift+j", command: "preview.toggle" },
  { key: "mod+r", command: "preview.refresh", when: "previewFocus" },
  { key: "mod+l", command: "preview.focusUrl", when: "previewFocus" },
  { key: "mod+=", command: "preview.zoomIn", when: "previewFocus" },
  { key: "mod++", command: "preview.zoomIn", when: "previewFocus" },
  { key: "mod+-", command: "preview.zoomOut", when: "previewFocus" },
  { key: "mod+0", command: "preview.resetZoom", when: "previewFocus" },
  { key: "mod+k", command: "commandPalette.toggle", when: "!terminalFocus" },
  { key: "mod+p", command: "filePicker.toggle", when: "!terminalFocus" },
  { key: "mod+shift+f", command: "projectSearch.toggle", when: "!terminalFocus" },
  { key: "mod+alt+shift+t", command: "themeEditor.toggle" },
  { key: "mod+s", command: "composer.stash", when: "!terminalFocus" },
  { key: "mod+n", command: "chat.new", when: "!terminalFocus" },
  { key: "mod+shift+o", command: "chat.new", when: "!terminalFocus" },
  { key: "mod+shift+n", command: "chat.newLocal", when: "!terminalFocus" },
  { key: "mod+shift+m", command: "modelPicker.toggle", when: "!terminalFocus" },
  { key: "mod+o", command: "editor.openFavorite" },
  { key: "mod+shift+[", command: "thread.previous" },
  { key: "mod+shift+]", command: "thread.next" },
  ...THREAD_JUMP_KEYBINDING_COMMANDS.map((command, index) => ({
    key: `mod+${index + 1}`,
    command,
  })),
  ...MODEL_PICKER_JUMP_KEYBINDING_COMMANDS.map((command, index) => ({
    key: `mod+${index + 1}`,
    command,
    when: "modelPickerOpen",
  })),
];

function normalizeKeyToken(token: string): string {
  if (token === "space") return " ";
  if (token === "esc") return "escape";
  return token;
}

export function parseKeybindingShortcut(value: string): KeybindingShortcut | null {
  const rawTokens = value
    .toLowerCase()
    .split("+")
    .map((token) => token.trim());
  const tokens = [...rawTokens];
  let trailingEmptyCount = 0;
  while (tokens[tokens.length - 1] === "") {
    trailingEmptyCount += 1;
    tokens.pop();
  }
  if (trailingEmptyCount > 0) {
    tokens.push("+");
  }
  if (tokens.some((token) => token.length === 0)) {
    return null;
  }
  if (tokens.length === 0) return null;

  let key: string | null = null;
  let metaKey = false;
  let ctrlKey = false;
  let shiftKey = false;
  let altKey = false;
  let modKey = false;

  for (const token of tokens) {
    switch (token) {
      case "cmd":
      case "meta":
        metaKey = true;
        break;
      case "ctrl":
      case "control":
        ctrlKey = true;
        break;
      case "shift":
        shiftKey = true;
        break;
      case "alt":
      case "option":
        altKey = true;
        break;
      case "mod":
        modKey = true;
        break;
      default: {
        if (key !== null) return null;
        key = normalizeKeyToken(token);
      }
    }
  }

  if (key === null) return null;
  return {
    key,
    metaKey,
    ctrlKey,
    shiftKey,
    altKey,
    modKey,
  };
}

function tokenizeWhenExpression(expression: string): WhenToken[] | null {
  const tokens: WhenToken[] = [];
  let index = 0;

  while (index < expression.length) {
    const current = expression[index];
    if (!current) break;

    if (/\s/.test(current)) {
      index += 1;
      continue;
    }
    if (expression.startsWith("&&", index)) {
      tokens.push({ type: "and" });
      index += 2;
      continue;
    }
    if (expression.startsWith("||", index)) {
      tokens.push({ type: "or" });
      index += 2;
      continue;
    }
    if (current === "!") {
      tokens.push({ type: "not" });
      index += 1;
      continue;
    }
    if (current === "(") {
      tokens.push({ type: "lparen" });
      index += 1;
      continue;
    }
    if (current === ")") {
      tokens.push({ type: "rparen" });
      index += 1;
      continue;
    }

    const identifier = /^[A-Za-z_][A-Za-z0-9_.-]*/.exec(expression.slice(index));
    if (!identifier) {
      return null;
    }
    tokens.push({ type: "identifier", value: identifier[0] });
    index += identifier[0].length;
  }

  return tokens;
}

export function parseKeybindingWhenExpression(expression: string): KeybindingWhenNode | null {
  const tokens = tokenizeWhenExpression(expression);
  if (!tokens || tokens.length === 0) return null;
  let index = 0;

  const parsePrimary = (depth: number): KeybindingWhenNode | null => {
    if (depth > MAX_WHEN_EXPRESSION_DEPTH) {
      return null;
    }
    const token = tokens[index];
    if (!token) return null;

    if (token.type === "identifier") {
      index += 1;
      return { type: "identifier", name: token.value };
    }

    if (token.type === "lparen") {
      index += 1;
      const expressionNode = parseOr(depth + 1);
      const closeToken = tokens[index];
      if (!expressionNode || !closeToken || closeToken.type !== "rparen") {
        return null;
      }
      index += 1;
      return expressionNode;
    }

    return null;
  };

  const parseUnary = (depth: number): KeybindingWhenNode | null => {
    let notCount = 0;
    while (tokens[index]?.type === "not") {
      index += 1;
      notCount += 1;
      if (notCount > MAX_WHEN_EXPRESSION_DEPTH) {
        return null;
      }
    }

    let node = parsePrimary(depth);
    if (!node) return null;

    while (notCount > 0) {
      node = { type: "not", node };
      notCount -= 1;
    }

    return node;
  };

  const parseAnd = (depth: number): KeybindingWhenNode | null => {
    let left = parseUnary(depth);
    if (!left) return null;

    while (tokens[index]?.type === "and") {
      index += 1;
      const right = parseUnary(depth);
      if (!right) return null;
      left = { type: "and", left, right };
    }

    return left;
  };

  const parseOr = (depth: number): KeybindingWhenNode | null => {
    let left = parseAnd(depth);
    if (!left) return null;

    while (tokens[index]?.type === "or") {
      index += 1;
      const right = parseAnd(depth);
      if (!right) return null;
      left = { type: "or", left, right };
    }

    return left;
  };

  const ast = parseOr(0);
  if (!ast || index !== tokens.length) return null;
  return ast;
}

export function compileResolvedKeybindingRule(rule: KeybindingRule): ResolvedKeybindingRule | null {
  const shortcut = parseKeybindingShortcut(rule.key);
  if (!shortcut) return null;

  if (rule.when !== undefined) {
    const whenAst = parseKeybindingWhenExpression(rule.when);
    if (!whenAst) return null;
    return {
      command: rule.command,
      shortcut,
      whenAst,
    };
  }

  return {
    command: rule.command,
    shortcut,
  };
}

export function compileResolvedKeybindingsConfig(
  config: ReadonlyArray<KeybindingRule>,
): ResolvedKeybindingsConfig {
  const compiled: ResolvedKeybindingRule[] = [];
  for (const rule of config) {
    const result = compileResolvedKeybindingRule(rule);
    if (result) {
      compiled.push(result);
    }
  }
  return compiled.slice(-MAX_KEYBINDINGS_COUNT);
}

export const DEFAULT_RESOLVED_KEYBINDINGS = compileResolvedKeybindingsConfig(DEFAULT_KEYBINDINGS);

// ── Focus-aware precedence ─────────────────────────────────────

/**
 * `when` identifiers that describe what currently owns keyboard focus. They
 * outrank every other identifier when two rules claim the same shortcut, which
 * is what lets a profile bind `ctrl+k` to kill-line inside a text field while
 * the same chord still opens the command palette everywhere else.
 */
export const KEYBINDING_FOCUS_IDENTIFIERS = [
  "editableFocus",
  "textInputFocus",
  "composerFocus",
  "terminalFocus",
  "previewFocus",
] as const;
export type KeybindingFocusIdentifier = (typeof KEYBINDING_FOCUS_IDENTIFIERS)[number];

const FOCUS_IDENTIFIER_SET: ReadonlySet<string> = new Set(KEYBINDING_FOCUS_IDENTIFIERS);

export function isKeybindingFocusIdentifier(name: string): name is KeybindingFocusIdentifier {
  return FOCUS_IDENTIFIER_SET.has(name);
}

const FOCUS_POSITIVE_WEIGHT = 4;
const CONTEXT_POSITIVE_WEIGHT = 2;
const NEGATED_WEIGHT = 1;

function scoreWhenNode(node: KeybindingWhenNode, negated: boolean): number {
  switch (node.type) {
    case "identifier": {
      if (node.name === "true" || node.name === "false") return 0;
      if (negated) return NEGATED_WEIGHT;
      return isKeybindingFocusIdentifier(node.name) ? FOCUS_POSITIVE_WEIGHT : CONTEXT_POSITIVE_WEIGHT;
    }
    case "not":
      return scoreWhenNode(node.node, !negated);
    case "and":
    case "or":
      return scoreWhenNode(node.left, negated) + scoreWhenNode(node.right, negated);
  }
}

/**
 * How specific a rule's `when` clause is. Higher wins when two rules match the
 * same event; ties fall back to config order (later rules win), which is the
 * ordering the resolver already used before profiles existed.
 */
export function keybindingWhenSpecificity(node: KeybindingWhenNode | undefined): number {
  if (!node) return 0;
  return scoreWhenNode(node, false);
}

// ── Built-in profiles ──────────────────────────────────────────

const EDITABLE = "editableFocus";

/**
 * Emacs motion, kill-ring, and case commands, scoped to a focused text field so
 * they never shadow an app shortcut while the user is not typing.
 *
 * `ctrl+u` is readline's unix-line-discard rather than emacs' universal-argument:
 * prefix arguments are not supported, and discarding to the line start is the
 * behaviour people actually reach for in a single-line field.
 */
export const EMACS_TEXT_EDITING_KEYBINDINGS: ReadonlyArray<KeybindingRule> = [
  { key: "ctrl+b", command: "textEdit.moveCharBackward", when: EDITABLE },
  { key: "ctrl+f", command: "textEdit.moveCharForward", when: EDITABLE },
  { key: "alt+b", command: "textEdit.moveWordBackward", when: EDITABLE },
  { key: "alt+f", command: "textEdit.moveWordForward", when: EDITABLE },
  { key: "ctrl+a", command: "textEdit.moveLineStart", when: EDITABLE },
  { key: "ctrl+e", command: "textEdit.moveLineEnd", when: EDITABLE },
  { key: "ctrl+p", command: "textEdit.moveLineUp", when: EDITABLE },
  { key: "ctrl+n", command: "textEdit.moveLineDown", when: EDITABLE },
  { key: "alt+shift+,", command: "textEdit.moveBufferStart", when: EDITABLE },
  { key: "alt+shift+.", command: "textEdit.moveBufferEnd", when: EDITABLE },
  { key: "ctrl+d", command: "textEdit.deleteCharForward", when: EDITABLE },
  { key: "ctrl+h", command: "textEdit.deleteCharBackward", when: EDITABLE },
  { key: "alt+d", command: "textEdit.deleteWordForward", when: EDITABLE },
  { key: "alt+backspace", command: "textEdit.deleteWordBackward", when: EDITABLE },
  { key: "ctrl+k", command: "textEdit.killLine", when: EDITABLE },
  { key: "ctrl+u", command: "textEdit.killLineBackward", when: EDITABLE },
  { key: "ctrl+w", command: "textEdit.killRegion", when: EDITABLE },
  { key: "alt+w", command: "textEdit.copyRegion", when: EDITABLE },
  { key: "ctrl+y", command: "textEdit.yank", when: EDITABLE },
  { key: "alt+y", command: "textEdit.yankPop", when: EDITABLE },
  { key: "ctrl+space", command: "textEdit.setMark", when: EDITABLE },
  { key: "ctrl+g", command: "textEdit.cancel", when: EDITABLE },
  { key: "ctrl+t", command: "textEdit.transposeChars", when: EDITABLE },
  { key: "alt+t", command: "textEdit.transposeWords", when: EDITABLE },
  { key: "alt+u", command: "textEdit.upcaseWord", when: EDITABLE },
  { key: "alt+l", command: "textEdit.downcaseWord", when: EDITABLE },
  { key: "alt+c", command: "textEdit.capitalizeWord", when: EDITABLE },
  { key: "ctrl+/", command: "textEdit.undo", when: EDITABLE },
  { key: "ctrl+j", command: "textEdit.newline", when: EDITABLE },
  // `ctrl+a` is beginning-of-line here, so select-all needs somewhere else to live.
  { key: "mod+shift+a", command: "textEdit.selectAll", when: EDITABLE },
];

/**
 * App shortcuts the emacs profile moves or duplicates. `alt+x` is the real
 * M-x analogue and matters because `mod+k` is kill-line inside a text field on
 * platforms where mod is ctrl; the `mod+k` rule is repeated so it keeps working
 * everywhere else.
 */
export const EMACS_APP_KEYBINDINGS: ReadonlyArray<KeybindingRule> = [
  { key: "alt+x", command: "commandPalette.toggle" },
  { key: "mod+k", command: "commandPalette.toggle", when: "!terminalFocus" },
];

export const EMACS_KEYBINDINGS: ReadonlyArray<KeybindingRule> = [
  ...EMACS_APP_KEYBINDINGS,
  ...EMACS_TEXT_EDITING_KEYBINDINGS,
];

interface BuiltInProfileDefinition {
  readonly id: KeybindingProfileId;
  readonly name: string;
  readonly extends?: KeybindingProfileId;
  readonly keybindings: ReadonlyArray<KeybindingRule>;
}

export const BUILT_IN_KEYBINDING_PROFILES: ReadonlyArray<BuiltInProfileDefinition> = [
  { id: "default", name: "Default", keybindings: DEFAULT_KEYBINDINGS },
  { id: "emacs", name: "Emacs", extends: "default", keybindings: EMACS_KEYBINDINGS },
];

function findBuiltInProfile(id: string): BuiltInProfileDefinition | null {
  return BUILT_IN_KEYBINDING_PROFILES.find((profile) => profile.id === id) ?? null;
}

// ── Profile resolution ─────────────────────────────────────────

/**
 * Applies one layer of rules onto another. A layer rule replaces every base
 * rule bound to the same command, so a profile that rebinds a command owns it
 * outright rather than stacking a second chord onto it; a layer that wants both
 * chords lists both.
 */
export function mergeKeybindingLayer(
  base: ReadonlyArray<KeybindingRule>,
  layer: ReadonlyArray<KeybindingRule>,
): ReadonlyArray<KeybindingRule> {
  if (layer.length === 0) return base;
  const overridden = new Set(layer.map((rule) => rule.command));
  return [...base.filter((rule) => !overridden.has(rule.command)), ...layer];
}

export interface ResolveKeybindingProfileInput {
  readonly profileId?: string | undefined;
  readonly profiles?: ReadonlyArray<KeybindingProfile> | undefined;
  readonly overrides?: ReadonlyArray<KeybindingRule> | undefined;
}

export interface ResolvedKeybindingProfile {
  readonly profileId: KeybindingProfileId;
  readonly keybindings: ReadonlyArray<KeybindingRule>;
  /** Set when the requested profile (or something in its chain) was missing. */
  readonly unresolvedProfileId: string | null;
}

function profileChain(
  profileId: string,
  profiles: ReadonlyArray<KeybindingProfile>,
): { readonly chain: ReadonlyArray<KeybindingProfile>; readonly unresolved: string | null } {
  const chain: KeybindingProfile[] = [];
  const seen = new Set<string>();
  let current: string | undefined = profileId;

  while (current !== undefined) {
    if (seen.has(current) || chain.length >= MAX_KEYBINDING_PROFILE_EXTENDS_DEPTH) {
      // A cycle or a runaway chain resolves to what we have so far rather than
      // hanging or throwing away the user's whole config.
      return { chain: chain.toReversed(), unresolved: current };
    }
    seen.add(current);

    // Built-in ids are reserved: checking them first stops a custom profile
    // called `default` from silently replacing the base every profile extends.
    const builtIn = findBuiltInProfile(current);
    if (builtIn) {
      chain.push({
        id: builtIn.id,
        name: builtIn.name,
        ...(builtIn.extends === undefined ? {} : { extends: builtIn.extends }),
        keybindings: builtIn.keybindings,
      });
      current = builtIn.extends;
      continue;
    }

    const custom = profiles.find((profile) => profile.id === current);
    if (!custom) {
      return { chain: chain.toReversed(), unresolved: current };
    }
    chain.push(custom);
    current = custom.extends ?? DEFAULT_KEYBINDING_PROFILE_ID;
  }

  return { chain: chain.toReversed(), unresolved: null };
}

/**
 * Flattens the active profile's `extends` chain and the user's own overrides
 * into the single ordered rule list the clients dispatch against.
 */
export function resolveKeybindingProfile(
  input: ResolveKeybindingProfileInput,
): ResolvedKeybindingProfile {
  const profiles = input.profiles ?? [];
  const requestedId = input.profileId ?? DEFAULT_KEYBINDING_PROFILE_ID;
  const { chain, unresolved } = profileChain(requestedId, profiles);

  let keybindings: ReadonlyArray<KeybindingRule> =
    chain.length > 0 && chain[0]?.id === DEFAULT_KEYBINDING_PROFILE_ID ? [] : DEFAULT_KEYBINDINGS;
  for (const profile of chain) {
    keybindings = mergeKeybindingLayer(keybindings, profile.keybindings);
  }
  keybindings = mergeKeybindingLayer(keybindings, input.overrides ?? []);

  return {
    profileId: unresolved === null ? requestedId : DEFAULT_KEYBINDING_PROFILE_ID,
    keybindings,
    unresolvedProfileId: unresolved,
  };
}

/** Profile list for the settings picker: built-ins first, then custom ones. */
export function keybindingProfileDescriptors(
  profiles: ReadonlyArray<KeybindingProfile>,
): ReadonlyArray<KeybindingProfileDescriptor> {
  const builtIns = BUILT_IN_KEYBINDING_PROFILES.map(
    (profile): KeybindingProfileDescriptor => ({
      id: profile.id,
      name: profile.name,
      builtIn: true,
      ...(profile.extends === undefined ? {} : { extends: profile.extends }),
    }),
  );
  const custom = profiles
    .filter((profile) => !isBuiltInKeybindingProfileId(profile.id))
    .map(
      (profile): KeybindingProfileDescriptor => ({
        id: profile.id,
        name: profile.name,
        builtIn: false,
        ...(profile.extends === undefined ? {} : { extends: profile.extends }),
      }),
    );
  return [...builtIns, ...custom];
}
