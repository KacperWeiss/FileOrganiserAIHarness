# File Organizer (Claude Agent SDK)

![Result of a run](../docs/organiser-using-claude-result.png)

A local web app. Enter a folder (default `Downloads/`, resolved from your home
folder) and press **Organize**:

1. **Flatten** (deterministic, no AI): every file in nested subfolders is moved to
   the folder's root (`name (1).ext` on name clashes), then the emptied
   subfolders are deleted.
2. **Confidential check** (no AI): every file is checked by name and content.
   Unambiguous secret files (`.env`, `*.key`, `*.pem`, `id_rsa`, `.npmrc`, …)
   go straight to `Confidential/`. Suspicious names (`passwords.txt`,
   `api_keys.csv`, `.env.example`, …) and files whose content contains API keys,
   tokens, private keys or passwords are flagged for your approval.
3. **Organize** (Claude agent): the agent inspects the files and sorts them
   into new subfolders. Every tool call is listed live in the UI.
4. **Guarantee**: if files are still at the root after the agent finishes, the
   agent is asked (up to twice) to finish them. Anything left after that goes to `Other/`.

## Agent tools (`file-tools.mjs`)

| Tool | Purpose |
| --- | --- |
| `files.list_directory` | List entries (type, size, extension), paged 300 at a time |
| `files.read_file` | First 16 KiB of a text file; binaries are reported as binary |
| `files.create_directory` | Create a subfolder |
| `files.remove_directory` | Remove an *empty* subfolder |
| `files.move_file` | Move a file; never overwrites; refuses flagged files and `Confidential/` |
| `files.move_to_confidential` | Move a flagged file to `Confidential/`; **asks you first** |

Every path is confined to the chosen folder: absolute paths, `..`, symlinks and
junctions are rejected.

## Confidentiality guardrails (`guardrails.mjs`)

Enforced in the tool callbacks, so they hold whatever the model tries:

- `read_file` **refuses** any file whose name indicates secrets, and anything in `Confidential/`.
- For all other files, secrets matched by regular expressions are replaced with
  `[REDACTED …]` **before** the text is returned to the model. The patterns cover
  Anthropic/OpenAI/GitHub/GitLab/AWS/Google/Slack/Stripe/Hugging Face/npm/SendGrid
  keys, JWTs, bearer tokens, private key blocks, passwords in URLs and
  `password=`/`api_key:`-style assignments; placeholders like
  `your_api_key_here` or `${TOKEN}` are ignored. Such a file becomes confidential.
- `move_to_confidential` is the only tool not pre-allowed: each call goes through
  `canUseTool`, which pauses the run, and the UI shows an approval card with the
  detection reason. **Yes** moves the file; **No** marks it as a false positive,
  and the agent organizes it normally.
- Flagged files the agent leaves behind are confirmed by the app itself at the end.

Limits: this is pattern matching, not a complete secret scanner. Binary and
Office/PDF files are not inspected for content (only their names), and unusual
secret formats can slip through.

## Run

```sh
npm install
copy .env.example .env   # then set ANTHROPIC_API_KEY in .env
npm start                # http://127.0.0.1:4318
```

An Anthropic API key is required (create one at [platform.claude.com](https://platform.claude.com/)).
The app refuses to start without one, and it stops any run where the bundled
Claude Code would fall back to a claude.ai login, because Anthropic does not
allow apps to offer claude.ai login to their users.

`.env` settings: `ANTHROPIC_API_KEY` (required), `MODEL_ID` (default `claude-opus-5-5`), `MAX_TURNS` (default 150), `PORT`.

## How the harness maps to the Agent SDK (`agent.mjs`)

| Concern | Implementation |
| --- | --- |
| Tools | `file-tools.mjs` handlers exposed as an in-process MCP server (`createSdkMcpServer`); the model sees `mcp__files__<name>` |
| No other capabilities | `tools: []` (no built-in Read/Write/Edit/Bash/Web), `strictMcpConfig`, `settingSources: []` (ignores your CLAUDE.md, hooks and settings), `skills: []` |
| Approvals | the five safe tools are in `allowedTools`; `move_to_confidential` goes to `canUseTool`, which shows the approval card. Every other tool is denied. |
| Follow-up turns | each is a fresh `query()` with the current state in the prompt (`persistSession: false`, so runs stay out of your Claude Code history) |
| Stop button | `abortController` |

The server refuses drive roots, your home folder (and its parents), and system or
application folders. Restructuring cannot be undone automatically, so try a
scratch copy first.
