# <img src=".claude-plugin/icon.png" width="36" height="36" align="absmiddle" alt="Eddie icon"> Eddie

> Eddie, your caddie for long Claude sessions.

Eddie is a side pane, not an assistant: it lists the prompts you gave
Claude this session and shows Claude's answer to the one you pick. It never
writes an answer of its own.

> [!TIP]
> **Built spec-first.** Every behaviour is an EARS requirement in
> [`SPEC.md`](https://github.com/vnsamy-code/eddie-cc-plugin/blob/main/SPEC.md):
> 162 in all, 154 named by ID in test titles. 1,378 tests; the integration
> tests draw the pane on the terminal, desktop, VS Code and mobile surfaces.

## Quick start

In Claude Code in a terminal, run (answer `y` to add the marketplace):

```
/plugin install eddie --marketplace vnsamy-code/eddie-cc-plugin
```

Open the pane with `/eddie` or <kbd>Alt</kbd>+<kbd>E</kbd>; <kbd>Esc</kbd>
takes you back to the prompt.

> [!WARNING]
> **Made for the terminal:** the desktop app, VS Code and mobile are
> not checked. On macOS, <kbd>Alt</kbd>+<kbd>E</kbd> needs Option to send
> Meta; `/eddie` always works.

## Why Eddie

When you work a problem through with Claude, the conversation is the work:
questions, pushback, alternatives, decisions. In a long session those
earlier answers scroll out of reach. Thirty prompts in, finding "the
Postgres schema it gave me earlier" means scrolling through pages of
replies and tool output. `/rewind` lists your prompts but not the answers,
and picking one rewinds the session. Eddie lists them newest first, tagged
`code` or `text`, shows each answer as Markdown without the tool calls, and
never rewinds or edits the conversation.

It is for people who use Claude as a sparring partner and go back to
earlier answers to compare, reconsider or build on them.

## The name

In memory of Eddie Lowery, the caddie in the film *The Greatest Game Ever
Played* (2005): at ten years old he carried Francis Ouimet's bag at the
1913 U.S. Open.

## Keys and settings

| Key | Does |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd> | Newer / older prompt; in an answer, scroll |
| <kbd>Enter</kbd> | Open the prompt's answer |
| <kbd>/</kbd> | Filter; <kbd>Enter</kbd> opens the newest match |
| <kbd>b</kbd> · <kbd>p</kbd> <kbd>←</kbd> · <kbd>n</kbd> <kbd>→</kbd> | In an answer: back to the list · older · newer |
| <kbd>[</kbd> <kbd>]</kbd> (<kbd>Home</kbd> <kbd>End</kbd>) | Latest / first prompt |
| <kbd>{</kbd> <kbd>}</kbd> | Wider / narrower, when docked |
| <kbd>Esc</kbd> | Back to the prompt (in the filter, clear it first) |

> [!NOTE]
> **Split view.** Docked in a tall terminal, the first <kbd>Enter</kbd> previews
> an answer below the list; then moving shows each prompt's answer,
> <kbd>Enter</kbd> opens it in full and <kbd>h</kbd> hides it.

| Setting | Values | Default | Effect |
| --- | --- | --- | --- |
| **Fuzzy filter** | on / off | off | "pgsch" finds "Postgres schema" |
| **Recent prompts** | 1 to 10 | 5 | Prompts the list shows at once |

Change them with `/plugin configure eddie@eddie`, then `/reload-plugins`.

## Development

```bash
git clone https://github.com/vnsamy-code/eddie-cc-plugin.git
cd eddie-cc-plugin
claude --plugin-dir .        # settings: /plugin configure eddie@inline
claude plugin validate .
claude plugin test .
```

License: Apache-2.0, [`LICENSE`](LICENSE), [`NOTICE`](NOTICE). Copyright 2026
Vignesh.
