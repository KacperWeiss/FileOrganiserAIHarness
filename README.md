# FileOrganiserAIHarness: one agent, two harnesses

A learning project: the same file-organizing agent built on two different agent
harnesses, so they can be compared side by side.

| Folder | Harness | Models |
| --- | --- | --- |
| [`OrganiserUsingOllamaModels/`](OrganiserUsingOllamaModels/) | [OpenWorker Harness SDK](https://openworker.com/docs/sdk/) (managed Rust runtime) | A local model through Ollama (no key, no cost; tested with `qwen3:14b`) |
| [`OrganiserUsingClaude/`](OrganiserUsingClaude/) | [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) (Claude Code as a library) | Claude through the Anthropic API |

Both are small local web apps with the same UI, tools and guardrails.

![OrganiserUsingOllamaModels after a run: 139 files sorted by qwen3:14b, with confidential files approved into Confidential/](docs/organiser-using-ollama-result.png)

*`OrganiserUsingOllamaModels` with `qwen3:14b` on a real Downloads folder: 139 files in
about 110 s. For this run I added 7 test files with fake credentials; the
confidential check flagged all of them, and each move to `Confidential/` was
approved in the UI. The local model left 48 files in `Other/`;
see [Claude vs a local model](#claude-vs-a-local-model-same-harness-rules-different-quality).*

![OrganiserUsingClaude after a run: 132 files sorted into 11 folders in 145 tool calls](docs/organiser-using-claude-result.png)

*`OrganiserUsingClaude` on the same folder, before the test credential files were
added: 132 files sorted into 11 folders in 145 tool calls; the resulting folders
are on the right. Personal file names are redacted.*

## What the agent does

You enter a folder (default `~/Downloads`) and press **Organize**:

1. **Flatten** (plain code): every file in nested subfolders is moved to the top
   level, renamed on clashes, and the emptied subfolders are deleted.
2. **Confidential check** (plain code, never the model): names and contents are
   scanned for secrets. `.env`, `*.key`, `*.pem`, `id_rsa`… go straight to
   `Confidential/`. Suspicious names and files containing API keys, tokens or
   passwords are flagged.
3. **Organize** (the agent): it lists the folder, creates category folders and
   moves every file. Each tool call appears live in the UI. Moving a flagged file
   to `Confidential/` asks you first, since flags can be false positives.
   Claude does this as one task. The local model gets it as small jobs: choose
   the folders, then sort 20 files at a time.
4. **Guarantee** (plain code): leftovers trigger a follow-up turn, then a final
   sweep into `Other/`. The result shown comes from the disk, not from the
   model's summary.

> ⚠️ This really moves and deletes folders, and it cannot be undone
> automatically. Try it on a copy first. It refuses drive roots, your home
> folder and system folders.

## The agent's tools

`list_directory`, `read_file`, `create_directory`, `remove_directory`,
`move_file`, `move_to_confidential`, plus `move_files` (a batch of moves in one
call) in the Ollama version. Each is confined to the chosen folder: no
absolute paths, no `..`, no symlinks, and no shell.

## Guardrails live in code, not in the prompt

- `read_file` refuses files whose names indicate secrets.
- Secrets in other files (Anthropic/OpenAI/GitHub/AWS/Google/Slack/Stripe… keys,
  JWTs, bearer tokens, private keys, passwords) are replaced with
  `[REDACTED …]` before the model sees the text.
- Flagged files can only be moved by `move_to_confidential`, and only with your
  approval. Nothing can be read from or moved out of `Confidential/`.

Pattern matching is a best-effort filter, not a complete secret scanner.

## Claude vs a local model: same harness rules, different quality

Both versions always place every file and always enforce the guardrails, because
that is code. The model only decides how good the sorting is:

| | Claude (Anthropic API) | `qwen3:14b` on a 16 GB GPU (Ollama) |
| --- | --- | --- |
| Task shape | One task: "organize this folder" | The app splits it into small jobs |
| The same real folder (132 files, +7 test credential files for Ollama) | 11 topic folders (Banking & Loans, Taxes & ZUS, Health…) | 48 of 139 files in `Other/` |
| Why | Broad knowledge: recognizes Polish bank statements, tax and insurance forms | Sorts what the name makes obvious; needs hints for Polish and abbreviations |
| Cost | Paid per token, needs an API key | Free and private, runs offline |

A bigger local model closes part of the gap. See
[Using a bigger model](OrganiserUsingOllamaModels/README.md#using-a-bigger-or-different-model).

## Comparing the two harnesses

| Concern | OpenWorker Harness SDK | Claude Agent SDK |
| --- | --- | --- |
| Agent loop | Rust runtime started by Node (`Harness.start`) | Bundled Claude Code started by `query()` |
| Custom tools | `harness.registerTools()` with JSON-schema callbacks | In-process MCP server (`createSdkMcpServer` + `tool()` with zod) |
| Removing other capabilities | `tools` list only names ours; planning/memory/scheduling off | `tools: []`, `settingSources: []`, `strictMcpConfig`, `skills: []` |
| Approvals | `approvals: { mode: 'only', tools: [...] }`; the run pauses, you `respond()` and `resumeStreamed()` | `allowedTools` for safe tools; `canUseTool` callback for the rest |
| State | Durable state dir; agent **and tool** definitions are immutable, so changes need new versioned names | No saved state needed (`persistSession: false`) |
| Task shape | The app splits the work into small jobs (choose folders, then sort 20 files at a time), each in a fresh session | One open-ended task; Claude plans and runs the whole loop |
| Local models | Yes (Ollama, OpenAI-compatible API) | No (Anthropic API only) |

### Lessons learned

- **Enforce rules in tool code.** The prompt explains the rules; the tool
  callbacks enforce them. A model that ignores the prompt still can't read a
  secret.
- **Give the model the fewest tools that do the job.** Six or seven narrow tools, and no
  general file access or shell.
- **Keep predictable steps out of the model.** Flattening, scanning and the final
  sweep are plain code. The model only chooses categories.
- **Check the real end state.** A local model's summary was wrong once; the UI
  shows folder counts read from the disk.
- **Test the plumbing with a scripted model.** A fake Anthropic endpoint
  exercised the approval/resume loop repeatably and for free. It proves the
  plumbing works, not answer quality.
- **Read the harness's state rules.** OpenWorker rejects changed agent or tool
  definitions under an existing name ("Harness rejected the request"); version
  the names.
- **Size the task to the model.** Claude handled "organize these 132 files" as
  one task. `qwen3:14b` failed at it: its hidden thinking used up the output
  budget, and replies were cut off or timed out. It works when the app owns the
  plan and gives the model small jobs with one batched tool call each, with
  thinking off.
- **Name tools exactly as the model sees them.** The harness exposes tools as
  `files_v4__move_files`. A prompt that said "call move_files" made qwen call
  `move_files`, and Ollama silently dropped the call to an unknown tool. The
  harness then saw an empty reply (`invalid_chat_completion`).
- **Local models need context.** Ollama's OpenAI-compatible endpoint ignores
  per-request `num_ctx`, so this project uses a Modelfile with a larger context
  (`OrganiserUsingOllamaModels/ollama/Modelfile`).
- **Generic errors hide simple limits.** OpenWorker answers both a changed
  definition and an agent name over 64 characters with the same "Harness
  rejected the request". Probing each setup call separately on a fresh state
  directory found the cause.

## Quick start

Requirements: Node.js 22.9+.

```sh
cd OrganiserUsingOllamaModels   # or OrganiserUsingClaude
npm install
copy .env.example .env       # Claude: set ANTHROPIC_API_KEY; Ollama: see its README
npm start
```

To try it safely, generate a fake Downloads folder first (149 files, nested
folders, a few planted fake secrets) and organize that:

```sh
python tools/make-sample-downloads.py %USERPROFILE%\Downloads\OrganizerDemo
```

`OrganiserUsingOllamaModels` serves on http://127.0.0.1:4317 and
`OrganiserUsingClaude` on http://127.0.0.1:4318. Each folder's README has the details.

## Credits

- [OpenWorker Harness SDK](https://openworker.com/docs/sdk/). The OpenWorker
  version was built with the help of the `openworker-harness-builder` coding
  skill, which is not included here. Install it with
  `npx @openworkerai/openworker-harness-builder --agent claude --project .`
- [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)

## License

[MIT](LICENSE)
