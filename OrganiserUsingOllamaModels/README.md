# File Organizer (OpenWorker Harness SDK + local Ollama model)

![Result of a run](../docs/organiser-using-ollama-result.png)

A local web app that runs entirely on your machine: no API key, no cloud. Enter
a folder (default `Downloads/`, resolved from your home folder) and press **Organize**:

1. **Flatten** (deterministic, no AI): every file in nested subfolders is moved to
   the folder's root (`name (1).ext` on name clashes), then the emptied
   subfolders are deleted.
2. **Confidential check** (no AI): every file is checked by name and content.
   Unambiguous secret files (`.env`, `*.key`, `*.pem`, `id_rsa`, `.npmrc`, …)
   go straight to `Confidential/`. Suspicious names (`passwords.txt`,
   `api_keys.csv`, `.env.example`, …) and files whose content contains API keys,
   tokens, private keys or passwords are flagged for your approval.
3. **Organize** (OpenWorker agent on a local model), as a series of small jobs:
   - *choose folders*: the model sees the file list and creates 4–12 category folders;
   - *sort in batches*: for every 20 files (`BATCH_SIZE`) a fresh session gets the
     batch and the existing folders, and moves them with one `move_files` call;
   - a second pass retries whatever is still at the root.
   Every tool call is listed live in the UI.
4. **Guarantee**: flagged files still at the root are confirmed with you, and
   anything else left goes to `Other/`.

### Why small jobs? (what went wrong before)

The first version gave the model one open-ended task: "organize this folder".
Run logs (`.state/runtime.sqlite3`) showed why that failed with `qwen3:14b`:

- **Hidden thinking ate the output budget.** Qwen3 "thinks" before every reply.
  Planning the moves of 140–190 files at once produced thousands of
  thinking tokens, then the reply was cut off mid-way
  (`invalid_chat_completion`) or the connection timed out (`transport`)
  before a single file was moved. Thinking is now off
  (`reasoning_effort: "none"`; `OLLAMA_THINK=1` turns it back on). Sorting by
  name doesn't need it, and replies are many times faster.
- **One call per file doesn't scale.** 150 files meant 150+ tool calls in one
  ever-growing conversation, on a 24k context. Now the app does the bookkeeping
  (what's left, which folders exist) and each job is short, with one batched call.
- The pattern: with a small local model, **the app owns the plan and the model makes
  small, bounded decisions.** A strong model (see `../OrganiserUsingClaude`) can own
  the whole loop.

## Results, and the limits of a small local model

Measured with `qwen3:14b` (Q4, 24k context) on an RX 9070 XT (16 GB):

| Folder | Files | Time | Jobs failed | Left in `Other/` |
| --- | --- | --- | --- | --- |
| Sample folder (`tools/make-sample-downloads.py`) | 149 | ~90 s | 0 | 7, all with meaningless names (`123456.pdf`, `temp.tmp`) |
| A real Downloads folder, first version of the prompts | 139 | ~110 s | 2 of 8 | 80 |
| The same folder, current version | 139 | ~110 s | 0 of 8 | 48 |

Every file always ends up in a folder and the guardrails always hold, because
the app enforces both. What the model decides is the *quality* of the sorting, and
that is where a 14B model falls short of Claude (`../OrganiserUsingClaude`), which
sorted the same folder as one task into 11 topic folders such as "Banking & Loans" and "Taxes & ZUS":

- **It knows less.** Names that need real-world knowledge stay in `Other/`:
  `Obciążenie 2024-01.pdf` (a bank statement), `Kartoteka 2024.pdf` (a social
  insurance record), `etykieta_….pdf` (a parcel label). Claude recognizes these;
  `qwen3:14b` mostly doesn't, especially in Polish.
- **It needs hand-holding.** A one-line hint that names are often Polish or
  abbreviated ("FV" = invoice, "bilet" = ticket…) cut `Other/` from 14 to 9 of 20
  test files. Claude needed no hint.
- **It can't run a long loop.** Claude kept the whole 132-file task in one
  conversation. The local model only works with the app splitting the work
  into small jobs (see above).
- **It is less consistent.** The folder plan changes between runs; one run may
  create a broad `Documents/` despite being asked not to.
- **Turning thinking on didn't help.** On the same 20 names it was ~3x slower
  for about the same result, so it is off by default.

## Using a bigger (or different) model

A larger model gives better sorting, if your GPU can hold it. Any Ollama model
with tool support works (filter by "Tools" at https://ollama.com/search).
Rough VRAM needs at the default 4-bit quantization, including a 24k context:

| GPU memory | Try |
| --- | --- |
| 8 GB | `qwen3:8b` (faster, weaker than 14b) |
| 12–16 GB | `qwen3:14b` (tested) |
| 24 GB or more | `qwen3:30b` (mixture of experts, fast for its size) or `qwen3:32b` |

Steps, e.g. for `qwen3:32b`:

1. Download it: `ollama pull qwen3:32b`.
2. Change the first line of `ollama/Modelfile` to `FROM qwen3:32b`, and create the
   variant with the larger context: `ollama create qwen3-32b-24k -f ollama/Modelfile`.
3. In `.env`, set `MODEL_ID=qwen3-32b-24k` and restart the server.

Notes:
- To give the model more context, raise `num_ctx` in the Modelfile and
  `OLLAMA_CONTEXT_LENGTH` in `.env` to the same value. A larger context needs more memory.
- If the model doesn't fit in VRAM, Ollama runs part of it on the CPU. It still
  works, just much slower; `ollama ps` shows the split.
- Each model gets its own agent in `.state/` (the name includes the model), so
  switching back and forth is safe. Keep `MODEL_ID` under about 20 characters:
  agent names are limited to 64.
- For models without a "thinking" mode, the `reasoning_effort` setting is ignored.

Tool errors (a blocked path, a missing file) are returned to the model as
`{ "error": … }`, not thrown. A thrown error tells OpenWorker the outcome is
unknown, and it ends the whole job ("Application tool outcome unknown").

## Agent tools (`file-tools.mjs`)

| Tool | Purpose |
| --- | --- |
| `list_directory` | List entries (type, size, extension), paged 300 at a time |
| `read_file` | First 16 KiB of a text file; binaries are reported as binary |
| `create_directory` | Create a subfolder |
| `remove_directory` | Remove an *empty* subfolder |
| `move_file` | Move one file; never overwrites; refuses flagged files and `Confidential/` |
| `move_files` | Move up to 50 files into existing folders in one call, with the same checks per file |
| `move_to_confidential` | Move a flagged file to `Confidential/`; **asks you first** |

The model sees them as `files_v4__<name>`. Every path is confined to the chosen
folder: absolute paths, `..`, symlinks and junctions are rejected.

## Confidentiality guardrails (`guardrails.mjs`)

Enforced in the tool callbacks, so they hold whatever the model tries:

- `read_file` **refuses** any file whose name indicates secrets, and anything in `Confidential/`.
- For all other files, secrets matched by regular expressions are replaced with
  `[REDACTED …]` **before** the text is returned to the model. The patterns cover
  Anthropic/OpenAI/GitHub/GitLab/AWS/Google/Slack/Stripe/Hugging Face/npm/SendGrid
  keys, JWTs, bearer tokens, private key blocks, passwords in URLs and
  `password=`/`api_key:`-style assignments; placeholders like
  `your_api_key_here` or `${TOKEN}` are ignored. Such a file becomes confidential.
- The agent definition uses `approvals: { mode: 'only', tools: ['files.move_to_confidential'] }`.
  Each such call pauses the run, and the UI shows an approval card with the
  detection reason. **Yes** moves the file; **No** marks it as a false positive,
  and the agent organizes it normally.
- Flagged files the agent leaves behind are confirmed by the app itself at the end.

Limits: this is pattern matching, not a complete secret scanner. Binary and
Office/PDF files are not inspected for content (only their names), and unusual
secret formats can slip through.

## Run

Requires [Ollama](https://ollama.com) and a model with tool support. Tested with
`qwen3:14b` on a 16 GB GPU.

Ollama's OpenAI-compatible API ignores a per-request context size, and its
default is too small, so create a variant with a larger context once. It reuses
the same weights, so nothing is downloaded or duplicated:

```sh
ollama pull qwen3:14b
ollama create qwen3-14b-24k -f ollama/Modelfile
npm install
copy .env.example .env   # MODEL_ID=qwen3-14b-24k
npm start                # http://127.0.0.1:4317
```

Settings in `.env`:

| Variable | Default | Meaning |
| --- | --- | --- |
| `MODEL_ID` | (required) | Ollama model name |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Ollama server |
| `OLLAMA_CONTEXT_LENGTH` | `24576` | Same as `num_ctx` in the Modelfile; used for compaction |
| `OLLAMA_THINK` | off | `1` enables the model's hidden reasoning (slower) |
| `BATCH_SIZE` | `20` | Files per sorting job |
| `PORT` | `4317` | |

Before touching any files, the app checks that Ollama is running and the model
is installed. The guardrails don't depend on the model: the app enforces them.

**Changing the code (harness gotchas):**

- The harness stores agent *and tool* definitions permanently in `.state/`.
  Changing a tool's description or schema, or adding a tool, needs a new
  `TOOL_NAMESPACE` in `file-tools.mjs` (currently `files_v4`). Changing the
  instructions, limits or approvals needs a new version in the agent name
  (`organizer-v4-…` in `server.mjs`).
- Agent names may be at most 64 characters.
- Otherwise startup fails with the generic "Harness rejected the request".
  `STATE_DIR` points the app at another state folder.

The server listens on 127.0.0.1 only and rejects cross-origin requests. It
refuses drive roots, your home folder (and its parents), and system or
application folders. Restructuring cannot be undone automatically, so try a
scratch copy first.
