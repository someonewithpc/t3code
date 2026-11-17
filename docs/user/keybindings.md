# Keybindings

Customize keyboard shortcuts in **Settings → Keybindings** on web and desktop. That page lists every available command ID and default binding.

To free a default shortcut, choose **Unassign** from its row menu (**Reset to default** restores it). To keep several sets of shortcuts, see [Profiles](#profiles).

> Note: `mod` means `Cmd` on macOS and `Ctrl` on Windows and Linux.

## Common composer shortcuts

| Action                      | Default           | Notes                                                              |
| --------------------------- | ----------------- | ------------------------------------------------------------------ |
| Start / finish dictation    | `mod+shift+d`     | `Esc` discards. See [Voice input](./voice-input.md).               |
| Opposite queue/steer action | `mod+Enter`       | Uses the non-default follow-up behavior while a turn runs.         |
| Start thread in background  | `mod+Alt+Enter`   | Also `mod+Enter` in a new thread; opens a fresh draft immediately. |
| Send first queued message   | `mod+Shift+Enter` | Steers if running, or starts a turn if stopped.                    |
| Pick model                  | `mod+shift+m`     | `mod+shift+up/down` switches providers inside the picker.          |
| Pick host / environment     | `mod+shift+h`     | Bind **Composer: Cycle Host** to step without a menu.              |
| Pick effort                 | `mod+shift+e`     | Bind **Increase/Decrease Effort** to step without a menu.          |
| Pick permissions            | `mod+shift+a`     |                                                                    |
| Pick workspace mode         | `mod+shift+x`     | `mod+shift+l` reuses the previous worktree directly.               |
| Pick Git branch             | `mod+shift+g`     |                                                                    |

Configure whether `Enter` sends or requires `mod+Enter` in **Settings → Chat → Send shortcut** (`Shift+Enter` always inserts a newline).

In the model picker, use `Left`/`Shift+Tab` to move to the provider list, `Right` to return to search or move into effort levels, and `Up`/`Down`/`Enter` to select.

## Copy pull request and thread references

- `mod+shift+c`: Copies the open PR's URL (or copies a thread chip link when no PR is open).
- `mod+shift+k`: Copies the open PR's `#number`.

Remap under **Copy Link or Thread** and **Copy Number** in **Settings → Keybindings**.

## Find

- **Current thread** (`chat.find`, default `mod+f` outside terminals/previews): Searches all messages and plans in the thread (requires an up-to-date server). Use `Enter` / `Shift+Enter` to step through matches and `Esc` to close.
- **Diffs** (`mod+f` inside a diff or PR Code tab): Searches all loaded files in the diff, unfolding matching files. Not configurable. Very large uncommitted diffs only search files loaded so far.
- **Browser page** (`preview.find`, default `mod+f` in a desktop browser tab): Searches the open page. If a page handles `mod+f` itself, use the browser's **⋮** menu. Not supported in web clients or streamed browser tabs.

## Hardware keyboards on iPad and Android

- **iPad**: `Cmd+1`–`Cmd+9` open the first nine visible threads; `Cmd+K` opens the command palette (prefix with `>` for actions only); `Cmd+Shift+H` cycles host on a new thread. `Return` sends (`Shift+Return` for newline; `Cmd+Return` for opposite follow-up). Change Return behavior in **Settings → Keyboard**.
- **Android**: Same composer Return behavior using `Ctrl` instead of `Cmd`. The on-screen keyboard's Return always inserts a newline.

## Profiles

A profile is a named set of shortcuts. T3 Code ships two: **Default** and [**Emacs**](#emacs-profile). Pick one from the profile menu in **Settings → Keybindings**. One profile is active at a time, and only its shortcuts apply.

Built-in profiles don't change. When you change a shortcut while one is selected, T3 Code creates a copy of it, such as "Emacs copy", switches to the copy and saves the change there. Later changes stay in that copy. Selecting the built-in again and changing a shortcut makes another copy. A change that leaves the shortcuts as they were makes none.

**Duplicate** makes a profile that starts from the active one under a name you choose, and switches to it. It keeps following the original: shortcuts you haven't changed in it change when the original does. **Rename** and **Delete** work on profiles you made. Deleting the active profile switches to the one it extends. A profile that another profile extends can't be deleted until that one is gone.

**New empty profile** makes a profile with no shortcuts at all and switches to it. Every command starts unassigned, so only the shortcuts you add apply.

When the scope picker covers several machines, profile changes and shortcut changes go to each of them, so they keep the same profiles. A machine where the change doesn't fit, for example because another profile is active there, reports an error and keeps its shortcuts.

## Edit the configuration file

Keybindings are stored on the environment's machine at `~/.t3/userdata/keybindings.json`:

```json
{
  "profile": "hugo",
  "profiles": {
    "hugo": {
      "name": "Hugo",
      "extends": "emacs",
      "keybindings": [
        { "key": "ctrl+alt+b", "command": "sidebar.toggle" },
        { "key": "mod+shift+g", "command": "terminal.new", "when": "terminalFocus" }
      ]
    }
  },
  "scripts": [{ "key": "mod+shift+r", "command": "script.test.run" }]
}
```

`profile` names the active profile. `profiles` holds the profiles you made, keyed by id, so a JSON merge can add one without touching the others. An id uses lowercase letters, digits and dashes. Profiles T3 Code creates get ids starting with `my-`, which no built-in profile uses. `extends` names the profile each one starts from, `default` if you leave it out, or `null` for a profile that starts from no shortcuts.

`scripts` holds the shortcuts of project scripts, the `script.<id>.run` commands. They apply whatever profile is active, so saving one never copies a built-in profile.

The file holds only your changes. The defaults come from the profile, so new defaults in later versions reach you without edits. A profile's rules for a command replace every rule its parent has for that command. To keep a default shortcut next to a new one, list both. To turn a default off, give it `"when": "false"`, which is what **Unassign** writes.

Older versions wrote a JSON array of rules that included every default. The first start after upgrading saves that file as `keybindings.json.pre-profiles` and converts it. Commands whose rules match the defaults of this or an earlier version are dropped. Project script shortcuts move to `scripts`. The rest, unassigned shortcuts included, go into a new profile named Custom that extends Default and becomes active. If nothing is left, Default stays active.

Invalid rules are ignored, and T3 Code keeps them in the file when it saves, so rules for commands from a newer version survive. If the file cannot be parsed, T3 Code uses the defaults and does not overwrite the file. Versions from before profiles cannot read the new format and fall back to their defaults. To go back to one, restore `keybindings.json.pre-profiles`.

### Rule shape and key syntax

Each rule requires `key` and `command`, plus an optional `when` condition. Project scripts use `script.{id}.run` (e.g. `script.test.run`).

Join modifiers and keys with `+` (`mod`, `cmd`/`meta`, `ctrl`/`control`, `alt`/`option`, `shift`).

### Key sequences

Separate keys with a space to bind a sequence of up to four keys, like Emacs prefix keys. With `ctrl+x ctrl+b`, press Ctrl+X, then Ctrl+B. Spaces next to a `+` do not split keys, so `ctrl + x` is still one key.

```json
{ "key": "ctrl+x ctrl+b", "command": "sidebar.toggle", "when": "!terminalFocus" }
```

After the first key, a small notice shows the keys pressed so far, and T3 Code waits for the next one with no timeout. A key that does not continue any sequence cancels it and shows that the sequence is undefined. Escape, a click, or moving focus also cancels. Keep `!terminalFocus` if the shell should still receive the first key.

To record a sequence in Settings, record the first key, then press **+** beside it for each further key. Each key has its own remove button, and clicking a key records it again. The same controls set an action's shortcut. Settings warns when one shortcut's keys start another's. Sequences run in the app window only. A focused desktop browser or HTML preview, and clients older than this feature, ignore them.

### When conditions

Available context keys: `terminalFocus`, `terminalOpen`, `previewFocus`, `previewOpen`, `rightPanelOpen`, `modelPickerOpen`, `usagePageOpen`, `composerFocus`, `draftThreadRoute`, `turnRunning`, `composerEmpty`, `editableFocus`, `isWeb`, `isDesktop`. Unknown keys evaluate to `false`.

Combine with `!`, `&&`, `||`, and parentheses:

```json
{ "key": "mod+j", "command": "terminal.toggle", "when": "terminalOpen && !terminalFocus" }
```

> Tip: `mod+1`–`mod+9` default to `isDesktop` so they don't hijack browser tabs. Remove that condition in Settings if you want thread jumps on web.

## Precedence

The last matching rule wins, even across different commands. Your own rules come after the profile's, so they win a shortcut they share with it. Place more specific rules after general ones. A key that starts an active sequence wins over a single-key rule on the same key, whatever their order.

## Commands with special behavior

- `thread.stop`: Interrupts the running turn (unbound by default).
- `thread.regenerateTitle`: Regenerates the focused thread's title (unbound by default).
- `thread.undo` (`mod+z`): Undoes recent sidebar actions (unpin, settle, snooze, archive, discard draft) within 5 seconds, including consecutive actions of the same kind.
- `navigation.back` (`mod+[`) / `navigation.forward` (`mod+]`): Moves through visited pages.
- `view.reload`: Reloads the app window (unbound by default). The desktop app's **View → Reload** menu item keeps `mod+r`.
- `chat.findNext` / `chat.findPrevious`: Open find like `chat.find`. While the find field has focus, they move to the next or previous match (unbound by default).
- `chat.new` / `chat.newLocal` / `chat.newWithoutProject` (`mod+alt+n`): Start new threads using your [new-thread defaults](./thread-sidebar.md#start-a-thread) or [without a project](./thread-sidebar.md#start-without-a-project).

## Text editing commands

The `text.*` commands edit the focused text field or the composer: moving by character, word, line, or the whole field, deleting, cutting, pasting, and swapping characters. They have no default shortcuts, so typing works as it always did until you bind them.

Cuts go to a list of recent cuts inside T3 Code, not to the system clipboard. Cuts made one after another in the same field join into one entry. `text.paste` inserts the newest entry, and `text.pasteOlder` right after it swaps in the entry before. `text.cutSelection` cuts the word before the caret when nothing is selected. After `text.anchorSelection`, moving the caret, with the arrow, Home and End keys too, selects text until you cut, copy, type, or run `text.clearSelection`. That includes their word and document motions, such as Alt+Left and Ctrl+End, or Cmd+Up on macOS.

The field remembers that position as its mark after the selection ends. `text.exchangePointAndMark` moves the caret to the mark and selects the text between them. Pasting, `text.cursorDocumentStart`, `text.cursorDocumentEnd`, and `text.selectAll` also set the mark.

`text.transposeWords` swaps the words before and after the caret. `text.upcaseWord`, `text.downcaseWord`, and `text.capitalizeWord` change the text from the caret to the end of the next word. `text.newline` starts a new line in the composer or a multi-line field without sending.

`text.cursorLineDown` and `text.cursorLineUp` act as Down and Up in a list: the command palette, pickers, and the composer's suggestions.

## Emacs profile

Choose **Emacs** from the profile menu in **Settings → Keybindings** to edit text fields and the composer with Emacs keys. In this profile, no app shortcut sits on a basic Emacs key, so `C-a`, `C-k`, `C-n` and the rest only edit text. The terminal gets them too, so `C-d` ends the shell and `C-w` deletes a word.

| Keys                                | In a text field                                         |
| ----------------------------------- | ------------------------------------------------------- |
| `C-f` `C-b` `M-f` `M-b`             | Move by character or word                               |
| `C-a` `C-e` `C-n` `C-p` `M-<` `M->` | Move by line or to either end                           |
| `C-d` `M-d` `M-DEL`                 | Delete a character, cut a word                          |
| `C-k` `C-u` `C-w` `M-w`             | Cut to the line end or start, cut or copy the selection |
| `C-y` `M-y`                         | Paste the newest cut, then swap in older ones           |
| `C-SPC` `C-g` `C-x C-x` `C-x h`     | Set the mark, clear it, swap with it, select all        |
| `C-t` `M-t` `M-u` `M-l` `M-c`       | Transpose, change word case                             |
| `C-j` `C-/`                         | New line without sending, undo                          |

`C-u` cuts to the start of the line as in a shell, since T3 Code has no prefix arguments.

App shortcuts move to Emacs keys where Emacs has one, and to `C-c` otherwise, the prefix Emacs leaves for users. `C-c` shortcuts don't apply in the terminal, where `C-c` interrupts the program.

| Command                                    | Emacs profile                              |
| ------------------------------------------ | ------------------------------------------ |
| Command palette                            | `M-x`                                      |
| File picker                                | `C-x C-f`                                  |
| Find in a thread or browser page           | `C-s`, and `C-r` backwards in a thread     |
| Close a right panel tab                    | `C-x k`                                    |
| Browser zoom                               | `C-x C-=`, `C-x C--`, `C-x C-0`            |
| Toggle the terminal                        | `` C-` `` or `C-c t`                       |
| Sidebar, diff, new thread, stash           | `C-c b`, `C-c d`, `C-c n`, `C-c s`         |
| Back, forward                              | `C-c [`, `C-c ]`                           |
| New right panel tab, usage, open in editor | `C-c w`, `C-c u`, `C-c o`                  |
| Browser address bar, reload                | `C-c l`, `C-c r`                           |
| Reload the app window                      | `C-c C-r`                                  |
| Undo a sidebar action                      | `C-c z`                                    |
| New, close, split terminal                 | `C-S-n`, `C-S-w`, `C-S-e`, in the terminal |

On macOS, these commands also keep their usual `Cmd` shortcuts.

## Reserved and platform shortcuts

- `mod+w` (desktop) closes the focused terminal, the selected range of right-panel tabs, or the active tab if there is no range. On web, browsers intercept `mod+w`. Rebind `rightPanel.close` and `terminal.close` to a shortcut such as `alt+w`.
- `mod+shift+t`: Reopens the last closed panel tab (files, diffs, PRs, browsers, devices) in order. Browser tabs reopen as fresh sessions. Rebind on web if your browser intercepts it.
- Keep `!terminalFocus` when remapping shortcuts that shouldn't intercept terminal input. `sidebar.toggle` ignores `Ctrl+B` inside terminals so `tmux` keeps its prefix (`Cmd+B` still works on macOS).

## Desktop quit shortcut

`Cmd+Q` (macOS) or `Ctrl+Q` (Windows/Linux) defaults to **Hold** mode: hold for 1.2 seconds or press twice within 500 ms. Change this in **Settings → General → Confirmations → Quit shortcut** to **Direct** or **Double press**. Quitting from the application menu always exits immediately.
