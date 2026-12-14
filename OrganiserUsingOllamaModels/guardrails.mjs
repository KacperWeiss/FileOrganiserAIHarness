// Confidential-content guardrails. Runs in Node, before anything reaches the
// model. Pattern matching is a best-effort filter, not a complete secret
// scanner: unusual formats and secrets inside binary/Office files are missed.
import { open, lstat } from 'node:fs/promises';

export const CONFIDENTIAL_DIR = 'Confidential';

// ------------------------------------------------------------ file names --

// Names that unambiguously hold secrets: moved to Confidential/ automatically.
const CERTAIN_NAMES = [
  [/^\.env(\.(?!example$|sample$|template$|dist$)[^.]+)*$/i, '.env file'],
  [/\.(key|pem|p12|pfx|jks|keystore|kdbx|ppk|ovpn)$/i, 'key/credential file extension'],
  [/^id_(rsa|dsa|ecdsa|ed25519)$/i, 'SSH private key'],
  [/^(\.npmrc|\.pypirc|\.netrc|_netrc|\.pgpass|\.git-credentials|\.htpasswd|credentials|kubeconfig)$/i, 'credentials config file'],
];

// Names that suggest secrets but may be innocent ("password-reset-guide.pdf"):
// reads are still refused, but moving to Confidential/ needs the user's approval.
const SUSPECT_NAMES = [
  [/^\.env\./i, '.env template'],
  [/pass(word|wd)|secret|credential|api[-_ ]?keys?|access[-_ ]?keys?|private[-_ ]?key|tokens?\b|(^|[^a-z])pat([^a-z]|$)|recovery[-_ ]?codes?|backup[-_ ]?codes?|2fa|seed[-_ ]?phrase|service[-_ ]?account|\.tfvars$|\.tfstate$/i,
    'file name suggests secrets'],
];

export function classifyName(name) {
  for (const [pattern, reason] of CERTAIN_NAMES) if (pattern.test(name)) return { level: 'certain', reason };
  for (const [pattern, reason] of SUSPECT_NAMES) if (pattern.test(name)) return { level: 'suspected', reason };
  return null;
}

// --------------------------------------------------------------- content --

// Placeholder values that should not count as secrets.
const PLACEHOLDER = /^(\$\{?[\w.]+\}?|<[^>]*>|\{\{[^}]*\}\}|x{4,}|\*{3,}|\.{3,}|your[-_\w]*|changeme|example\w*|dummy|redacted|none|null|true|false|undefined|process\.env\.\w+|os\.environ.*|env\(.*)$/i;

const DETECTORS = [
  ['private key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ['OpenAI API key', /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/g],
  ['GitLab token', /\bglpat-[A-Za-z0-9_-]{20,}/g],
  ['AWS access key ID', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}/g],
  ['Slack webhook', /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/g],
  ['Stripe key', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ['Hugging Face token', /\bhf_[A-Za-z0-9]{30,}/g],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/g],
  ['SendGrid key', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g],
  ['JSON Web Token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
  ['bearer token', /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/g],
];

// Value-only redaction: keep the key name / URL, hide the secret part.
const VALUE_DETECTORS = [
  ['password in URL', /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)([^\s@/]{3,})(@)/gi],
  ['secret assignment', /((?:^|[\s{,;"'])["']?[\w.-]*(?:api[-_.]?key|apikey|secret|token|passw(?:or)?d|pwd|client[-_.]?secret|access[-_.]?key|auth[-_.]?key|private[-_.]?key|credentials?)[\w.-]*["']?\s*(?:=|:|=>)\s*["']?)([^\s"',;}{]{8,})()/gim],
];

export function redactSecrets(text) {
  const kinds = new Set();
  let count = 0;
  for (const [kind, pattern] of DETECTORS)
    text = text.replace(pattern, () => { kinds.add(kind); count++; return `[REDACTED ${kind}]`; });
  for (const [kind, pattern] of VALUE_DETECTORS)
    // Both patterns have exactly three groups: prefix, secret value, suffix.
    text = text.replace(pattern, (match, prefix, value, suffix) => {
      if (PLACEHOLDER.test(value) || value.startsWith('[REDACTED')) return match;
      kinds.add(kind); count++;
      return `${prefix}[REDACTED]${suffix}`;
    });
  return { text, count, kinds: [...kinds] };
}

// Reads a bounded prefix of a file. Returns null for binary files.
export async function readTextPrefix(path, limit) {
  const stat = await lstat(path);
  if (!stat.isFile()) throw Error('Not a regular file');
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(Math.min(limit, stat.size));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const bytes = buffer.subarray(0, bytesRead);
    if (bytes.subarray(0, 8192).includes(0)) return { binary: true, size: stat.size };
    return { binary: false, size: stat.size, text: bytes.toString('utf8'), truncated: stat.size > bytesRead };
  } finally { await handle.close(); }
}

const SCAN_LIMIT = 2 * 1024 * 1024;

// Full classification used by the app's pre-scan (never shown to the model).
export async function classifyFile(path, name) {
  const byName = classifyName(name);
  if (byName) return { ...byName, source: 'name', kinds: [] };
  const content = await readTextPrefix(path, SCAN_LIMIT);
  if (content.binary) return null;
  const { count, kinds } = redactSecrets(content.text);
  return count ? { level: 'suspected', source: 'content', reason: `contains ${kinds.join(', ')}`, kinds, count } : null;
}

// ------------------------------------------------------ flagged registry --

// Tracks flagged files by their current path (lower-cased: Windows paths are
// case-insensitive). "cleared" means the user rejected the flag.
export class ConfidentialRegistry {
  #entries = new Map();
  key(relativePath) { return relativePath.replaceAll('\\', '/').toLowerCase(); }
  flag(relativePath, info) {
    const key = this.key(relativePath);
    const existing = this.#entries.get(key);
    if (existing?.cleared) return existing;
    const entry = { path: relativePath, cleared: false, ...existing, ...info };
    this.#entries.set(key, entry);
    return entry;
  }
  get(relativePath) { return this.#entries.get(this.key(relativePath)) ?? null; }
  pending(relativePath) { const e = this.get(relativePath); return e && !e.cleared ? e : null; }
  clear(relativePath) { const e = this.get(relativePath); if (e) e.cleared = true; }
  forget(relativePath) { this.#entries.delete(this.key(relativePath)); }
}
