# Keybindings

Edit keybindings from **Settings** → **Keybindings**. That page lists every command, its current
shortcut, whether it is a default or your own, and warns about conflicts.

The same configuration lives in `~/.t3/userdata/keybindings.json` on the machine running the
server, if you prefer editing it directly.

```json
{
  "profile": "emacs",
  "profiles": [],
  "keybindings": [
    { "key": "mod+g", "command": "terminal.toggle" },
    { "key": "mod+shift+g", "command": "terminal.new", "when": "terminalFocus" }
  ]
}
```

`profile` names the profile in effect, `profiles` holds any profiles you define yourself, and
`keybindings` holds your own rules, applied on top of the profile. The defaults are not written
into the file: they come from the profile, so the file only ever contains what you chose. A file
written by an older version is a bare array of rules; it is migrated the first time the server
starts, keeping the rules that differ from the defaults and dropping the copied defaults.

Invalid rules are ignored. A file that cannot be parsed is ignored entirely, the server logs a
warning, and T3 Code refuses to overwrite it so nothing you wrote is lost.

## Profiles

A profile decides the starting set of bindings. Two ship with T3 Code:

- **Default** — the stock shortcuts. Text fields keep their native behaviour.
- **Emacs** — everything in Default, plus emacs editing commands inside text fields.

Switch between them in **Settings** → **Keybindings** → **Profile**. Your own rules under
`keybindings` stay in effect across a switch, so changing profile never discards your
customizations.

### Custom Profiles

Use the **+** button next to the profile picker to create one. A new profile extends whichever
profile was active, so the usual path is to pick the closest built-in and then adjust. You can also
write one by hand:

```json
{
  "profile": "mine",
  "profiles": [
    {
      "id": "mine",
      "name": "Mine",
      "extends": "emacs",
      "keybindings": [{ "key": "ctrl+alt+b", "command": "sidebar.toggle" }]
    }
  ]
}
```

`extends` defaults to `default`. A profile's rules replace every rule its parent bound to the
same command, so rebinding a command takes it over rather than adding a second shortcut; list both
rules if you want both. `default` and `emacs` are reserved names and cannot be redefined.

## Emacs Text Editing

With the Emacs profile active, these work in any text field — the composer, search boxes, settings
inputs. They do not apply in the terminal, which passes keys to the shell and its own readline.

| Keys | Action |
| --- | --- |
| `C-b` / `C-f` | Back / forward one character |
| `M-b` / `M-f` | Back / forward one word |
| `C-a` / `C-e` | Start / end of line |
| `C-p` / `C-n` | Previous / next line |
| `M-<` / `M->` | Start / end of the field |
| `C-d` / `C-h` | Delete character forward / backward |
| `M-d` / `M-DEL` | Delete word forward / backward |
| `C-k` / `C-u` | Kill to end / start of line |
| `C-SPC` | Set the mark |
| `C-w` / `M-w` | Kill / copy the region |
| `C-y` / `M-y` | Yank / cycle back through the kill ring |
| `C-t` / `M-t` | Transpose characters / words |
| `M-u` / `M-l` / `M-c` | Upcase / downcase / capitalize word |
| `C-/` | Undo |
| `C-j` | Insert a newline without sending |
| `C-g` | Clear the mark |

Consecutive kills accumulate into one entry, so `C-k C-k` yanks back both lines. The kill ring is
shared across fields: kill in the composer and yank into a settings input.

`C-u` is readline's "discard to start of line" rather than emacs' prefix argument, which T3 Code
does not support. `C-x` prefixed chords are not supported either, so `M-x` opens the command
palette and `mod+shift+a` selects all.

On macOS the Option key normally types accented characters; the Emacs profile claims it for
`M-` bindings while a text field has focus.

## Rule Shape

- `key` (required): shortcut string, like `mod+j`, `ctrl+k`, `cmd+shift+d`
- `command` (required): the command ID to run
- `when` (optional): boolean expression controlling when the shortcut is active

## Key Syntax

Modifiers: `mod` (`cmd` on macOS, `ctrl` elsewhere), `cmd` / `meta`, `ctrl` / `control`, `shift`,
`alt` / `option`.

Examples: `mod+j`, `mod+shift+d`, `ctrl+l`, `cmd+k`.

## Commands

Commands are IDs like `terminal.toggle`, `commandPalette.toggle`, `preview.refresh`, and
`chat.new`. Project scripts are addressable as `script.{id}.run`, for example `script.test.run`.

`filePicker.toggle` opens file search for the active project and defaults to `mod+p`.
`projectSearch.toggle` searches inside the active project's files and defaults to `mod+shift+f`.
Repeating either shortcut closes that search, and switching shortcuts replaces the open search.
`themeEditor.toggle` opens or closes the floating theme editor and defaults to
`mod+alt+shift+t`. Select a color label to spotlight the elements that use it; select the label
again to clear the spotlight. The swatch and hex field keep that color selected while you edit it.
Advanced mode groups related app tokens into a smaller set of color families. Changing a family
updates its paired text and interaction states while leaving every unrelated imported color intact.
Use **Inspect** to pick an element in the app and reveal its color token. Inspect disarms after one
successful pick; its hover glow and badge preview the element and color family that click will select.
**Cancel** or `Escape` exits Inspect and clears its selection and spotlight.

`rightPanel.toggleMaximized` maximizes or restores the open right panel. It has no default shortcut,
so add one in **Settings** → **Keybindings** if you want to use it.

The command palette searches active thread titles, projects, branches, user messages, and final
agent responses across connected environments. Message matches show one labeled excerpt while
keeping the thread's project, branch, and machine context visible. Message search begins after two
characters and uses SQLite's ASCII case-insensitive matching.

The full command list and the current defaults are shown in **Settings** → **Keybindings**, which
always matches the build you are running. Use that rather than a copied list.

Note that `chat.new` and `chat.newLocal` both create a thread through the same path. A new thread
inherits the project you were in, along with model and mode selections. Branch, worktree, and
environment mode always come from your configured defaults, not from the thread you were looking
at. To keep a worktree, use the explicit "new thread in this worktree" action in the branch
toolbar. The only difference between the two commands: with the current sidebar and more than one
project, `chat.new` opens a project chooser first.

## `when` Conditions

A `when` expression is evaluated against context keys describing the current UI state. The keys
the app supplies today are `terminalFocus`, `terminalOpen`, `previewFocus`, `previewOpen`,
`modelPickerOpen`, `editableFocus`, `textInputFocus`, and `composerFocus`. The set is open and
grows over time, so treat that as the current list rather than a fixed one. Any key the running app
does not supply evaluates to `false`.

`editableFocus` is true whenever a text field or the composer has focus; `textInputFocus` and
`composerFocus` narrow that to one or the other. The terminal is never an editable surface.

Operators: `!` (not), `&&` (and), `||` (or), and parentheses.

Examples:

- `"when": "terminalFocus"`
- `"when": "terminalOpen && !terminalFocus"`
- `"when": "!terminalFocus"`

## Precedence

For a key event, every rule whose `key` matches and whose `when` evaluates to `true` is a
candidate. Among those:

- The most specific `when` wins. A rule naming the focused surface (`editableFocus`,
  `terminalFocus`, `composerFocus`, `textInputFocus`, `previewFocus`) beats one that only names
  another condition, which in turn beats a rule with no `when` at all.
- Ties are broken by order, and later rules win. Your own `keybindings` come after the profile's,
  so they take precedence over it.

This is what lets one chord mean two things. Under the Emacs profile on Linux, `ctrl+k` is
kill-line while you are typing in a field and opens the command palette anywhere else, because the
editing rule names `editableFocus` and the palette rule does not.

Precedence is across commands, not only within the same command: a rule for a different command can
take a key away from another.
