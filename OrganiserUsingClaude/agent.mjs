// Claude Agent SDK harness for the organizer. Replaces the OpenWorker harness:
// the same scoped tool handlers (file-tools.mjs) are exposed as an in-process
// MCP server, Claude Code's built-in tools are switched off, and the one tool
// that needs a person (move_to_confidential) goes through canUseTool.
//
// Authentication: the bundled Claude Code is given ANTHROPIC_API_KEY. A turn
// that would run on a claude.ai login instead is stopped unless allowLogin is
// set (the author's personal local setup; see server.mjs).
import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { fileTools, TOOL_NAMESPACE } from './file-tools.mjs';

export const mcpName = name => `mcp__${TOOL_NAMESPACE}__${name}`;
export const APPROVAL_TOOL = mcpName('move_to_confidential');

// Converts the handlers' small JSON schemas into the zod shape tool() expects.
function zodShape(schema) {
  const shape = {};
  for (const [key, spec] of Object.entries(schema.properties)) {
    let field = spec.type === 'integer' ? z.number().int() : z.string();
    if (spec.minimum !== undefined) field = field.min(spec.minimum);
    shape[key] = schema.required.includes(key) ? field : field.optional();
  }
  return shape;
}

// Builds the MCP server once per run: handlers read the run's root, registry
// and abort signal through getRun(), exactly as under the OpenWorker harness.
function toolServer(getRun, onActivity) {
  const handlers = fileTools(getRun, onActivity);
  let callCounter = 0;
  const tools = Object.entries(handlers.tools).map(([name, handler]) =>
    tool(name, handler.description, zodShape(handler.inputSchema), async args => {
      const run = getRun();
      const context = {
        workspace: run.root, signal: run.controller.signal,
        sessionId: 'claude', turnId: String(run.turn), callId: `c${++callCounter}`,
        progress: async () => {},
      };
      try {
        const result = await handler.execute(args, context);
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: error.message }], isError: true };
      }
    }, { alwaysLoad: true }));
  return createSdkMcpServer({ name: TOOL_NAMESPACE, version: '1.0.0', tools });
}

// Runs one agent turn (a fresh query) and streams its text to the browser.
// approve(toolName, input) returns true/false for move_to_confidential calls.
export async function runAgentTurn({ run, prompt, instructions, model, maxTurns, allowLogin = false, onActivity, approve, send }) {
  const autoTools = Object.keys(fileTools(() => null).tools)
    .filter(name => name !== 'move_to_confidential').map(mcpName);
  const stream = query({
    prompt,
    options: {
      cwd: run.root,
      model,
      systemPrompt: instructions,          // replaces Claude Code's own prompt
      tools: [],                           // no built-in Read/Write/Edit/Bash/Web tools
      mcpServers: { [TOOL_NAMESPACE]: toolServer(() => run, onActivity) },
      strictMcpConfig: true,               // ignore MCP servers from your Claude config
      settingSources: [],                  // ignore your CLAUDE.md, hooks and settings
      skills: [],                          // no skills
      allowedTools: autoTools,             // run without asking
      permissionMode: 'default',
      // Everything not pre-allowed lands here: only the approval tool may pass.
      canUseTool: async (toolName, input, { mcpServer }) => {
        if (toolName === APPROVAL_TOOL && mcpServer?.source === 'sdk') {
          return (await approve(toolName, input))
            ? { behavior: 'allow' }
            : { behavior: 'deny', message: 'The user says this file is NOT confidential. Organize it normally with move_file.' };
        }
        return { behavior: 'deny', message: `Tool ${toolName} is not available.` };
      },
      maxTurns,
      persistSession: false,               // keep these runs out of your Claude Code history
      abortController: run.controller,
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'organiser-using-claude/1.0.0' },
    },
  });

  let text = '';
  for await (const message of stream) {
    if (message.type === 'system' && message.subtype === 'init') {
      // 'none' means no API key: Claude Code fell back to a claude.ai login.
      if (message.apiKeySource === 'none' && !allowLogin) {
        run.controller.abort();
        return { status: 'failed', reason: 'no API key in use; this app requires ANTHROPIC_API_KEY' };
      }
      send({ type: 'auth', source: message.apiKeySource, model: message.model ?? model });
    } else if (message.type === 'assistant') {
      for (const block of message.message?.content ?? [])
        if (block.type === 'text' && block.text) { text += (text ? '\n' : '') + block.text; send({ type: 'text', text }); }
      send({ type: 'waiting', elapsedMs: 0 });
    } else if (message.type === 'result') {
      if (message.subtype === 'success') {
        if (message.result) send({ type: 'text', text: message.result });
        return { status: 'completed' };
      }
      return { status: 'failed', reason: message.subtype, errors: message.errors };
    }
  }
  return { status: run.controller.signal.aborted ? 'cancelled' : 'failed', reason: 'stream ended without a result' };
}
