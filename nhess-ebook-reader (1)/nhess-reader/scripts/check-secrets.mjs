// Quick safety check before you upload to GitHub:  npm run check:secrets
// Looks for things that must never be public (keys, tokens, passwords, private files). It does not send anything anywhere.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);
const BAD_FILES = /(^|\/)(\.env(\..*)?|id_rsa.*|.*\.pem|.*\.key|.*\.p12|.*\.pfx|.*\.nhessbackup|.*\.epub)$/i;
const PATTERNS = [
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['OpenAI/Anthropic style key', /\bsk-[A-Za-z0-9_-]{20,}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{30,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['Private key block', /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/],
  ['Hard-coded password/secret', /\b(password|passwd|secret|api[_-]?key|access[_-]?token)\b\s*[:=]\s*['"][^'"\s]{6,}['"]/i],
];
const TEXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.json', '.html', '.css', '.md', '.yml', '.yaml', '.txt', '.webmanifest', '.svg']);
const hits = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (BAD_FILES.test(p.replace(/\\/g, '/'))) hits.push(`${p}: private-looking file`);
    if (!TEXT.has(extname(p))) continue;
    if (p.endsWith('check-secrets.mjs')) continue;
    const text = readFileSync(p, 'utf8');
    for (const [label, re] of PATTERNS) if (re.test(text)) hits.push(`${p}: ${label}`);
  }
})('.');
if (hits.length) { console.log('Found things to review before uploading:\n - ' + hits.join('\n - ')); process.exit(1); }
console.log('OK: no keys, tokens, passwords or private files found.');
