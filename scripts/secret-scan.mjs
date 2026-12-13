#!/usr/bin/env node
/**
 * LUCID — Standalone Secret & Sensitive File Scanner
 * Works in pre-commit (--staged), pre-push (--push), and CI/repo (--repo) modes.
 * Independent of AI coordination docs (AGENTS.md / prompts / .agents).
 * NEVER outputs raw secret values — all matches are strictly redacted.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const args = new Set(process.argv.slice(2));
const mode = args.has('--staged') ? 'staged' : args.has('--push') ? 'push' : 'repo';

// Forbidden file path patterns that must NEVER be committed or pushed
const FORBIDDEN_PATH_RULES = [
  { id: 'env-file', test: (p) => /(^|\/)\.env($|\.)/i.test(p) && !/(^|\/)\.env\.example$/i.test(p), reason: 'Real .env file (only *.env.example is allowed)' },
  { id: 'private-key', test: (p) => /\.(pem|key|p12|pfx|jks|keystore|ppk)$/i.test(p) || /(^|\/)(id_rsa|id_ed25519)(\.|$)/i.test(p), reason: 'Private key or certificate material' },
  { id: 'credentials-json', test: (p) => /(^|\/).*?(credentials|service[-_]?account|secrets).*\.json$/i.test(p), reason: 'Credentials or service account JSON file' },
  { id: 'mcp-secret-config', test: (p) => /(^|\/)(\.?mcp(\.[^/]+)?|mcp-config[^/]*)\.json$/i.test(p), reason: 'MCP configuration file that may hold tokens/secrets' },
  { id: 'browser-auth-state', test: (p) => /(^|\/)(.*(storage[-_]?state|auth[-_]?state|cookies).*\.json|.*\.har)$/i.test(p) || /(^|\/)playwright\/\.auth\//i.test(p), reason: 'Browser cookies / Playwright authentication storage state' },
  { id: 'db-dump', test: (p) => /\.(dump|sql\.bak|backup|bak|sqlite|sqlite3)$/i.test(p) || /(^|\/)(backups|dumps)\//i.test(p), reason: 'Database dump or backup file' },
  { id: 'cloud-local-dir', test: (p) => /(^|\/)\.(vercel|netlify|supabase)\//i.test(p), reason: 'Cloud CLI local state directory' },
  { id: 'local-upload', test: (p) => /^backend\/uploads\//.test(p) && p !== 'backend/uploads/.gitkeep', reason: 'Local uploaded binary file' },
  { id: 'test-artifacts', test: (p) => /^(playwright-report|frontend\/playwright-report|test-results|frontend\/test-results|blob-report)\//.test(p), reason: 'Browser test artifacts/traces/screenshots' },
];

// Built-in zero-dependency secret content patterns (defense-in-depth alongside Gitleaks)
const CONTENT_SECRET_RULES = [
  { id: 'private-key-block', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { id: 'github-pat', regex: /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{30,}|ghs_[A-Za-z0-9]{30,})\b/ },
  { id: 'aws-access-key', regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { id: 'supabase-secret-key', regex: /\bsb_secret_[A-Za-z0-9_-]{20,}\b/ },
  { id: 'vercel-blob-token', regex: /\bvercel_blob_rw_[A-Za-z0-9_-]{16,}\b/ },
  { id: 'cloudinary-url', regex: /\bcloudinary:\/\/[0-9]+:[A-Za-z0-9_-]{10,}@[A-Za-z0-9_-]+/i },
  { id: 'postgres-uri-secret', regex: /\bpostgres(?:ql)?:\/\/[^/\s:@]+:[^/\s@]{4,}@[^\s"'`]+/i },
  { id: 'lucid-session-jwt-cookie', regex: /\b(?:lucid_access_token|lucid_refresh_token)=eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { id: 'hardcoded-env-secret', regex: /\b(?:JWT_ACCESS_SECRET|JWT_REFRESH_SECRET|SUPABASE_SERVICE_ROLE_KEY|BLOB_READ_WRITE_TOKEN|CLOUDINARY_API_SECRET|R2_SECRET_ACCESS_KEY|R2_SESSION_TOKEN|DB_PASSWORD|TEST_DB_PASSWORD|DB_APP_PASSWORD|DB_OWNER_PASSWORD|DB_REPORT_PASSWORD|POSTGRES_PASSWORD|SEED_DEMO_PASSWORD)\s*[:=]\s*["']?(?!change_me|replace_with|<|\$\{|process\.env)[^\s"'`#]{8,}["']?/i },
];

const PLACEHOLDER_ALLOWLIST = [
  /change_me_local_[a-z0-9_]+/i,
  /replace_with_random_32_plus_char_[a-z_]+/i,
  /replace_with_supabase_service_role_key/i,
  /postgres(?:ql)?:\/\/[^/\s:@]+:(?:password|change_me[^@\s]*|<password>|YOUR_PASSWORD)@/i,
  /<project_ref>/i,
];

const SKIP_CONTENT_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.eot', '.pdf', '.zip', '.gz',
]);

function git(cmdArgs, allowFail = false) {
  const res = spawnSync('git', cmdArgs, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  if (res.status !== 0 && !allowFail) {
    throw new Error(`git ${cmdArgs.join(' ')} failed: ${(res.stderr || res.stdout || '').trim()}`);
  }
  return res;
}

function getTargetFiles() {
  if (mode === 'staged') {
    const out = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR']).stdout;
    return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  }
  const out = git(['ls-files']).stdout;
  return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

function readFileContent(relPath) {
  if (mode === 'staged') {
    const res = git(['show', `:${relPath}`], true);
    return res.status === 0 ? res.stdout : '';
  }
  const abs = path.join(repoRoot, relPath);
  if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) return '';
  return fs.readFileSync(abs, 'utf8');
}

function isAllowlistedLine(relPath, line) {
  if (/(^|\/)\.env\.example$/i.test(relPath) || relPath === '.gitleaks.toml' || relPath === 'scripts/secret-scan.mjs') {
    return true;
  }
  return PLACEHOLDER_ALLOWLIST.some((rx) => rx.test(line));
}

function runBuiltinScan(files) {
  const findings = [];
  for (const relPath of files) {
    const norm = relPath.replace(/\\/g, '/');
    for (const rule of FORBIDDEN_PATH_RULES) {
      if (rule.test(norm)) {
        findings.push({ type: 'FORBIDDEN_FILE', rule: rule.id, file: norm, line: 0, detail: rule.reason });
      }
    }
    const ext = path.extname(norm).toLowerCase();
    if (SKIP_CONTENT_EXT.has(ext) || norm.endsWith('package-lock.json')) continue;

    let content = '';
    try {
      content = readFileContent(norm);
    } catch {
      continue;
    }
    if (!content || content.includes('\u0000')) continue;

    const lines = content.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (isAllowlistedLine(norm, line)) continue;
      for (const rule of CONTENT_SECRET_RULES) {
        if (rule.regex.test(line)) {
          findings.push({
            type: 'SECRET_PATTERN',
            rule: rule.id,
            file: norm,
            line: idx + 1,
            detail: 'Potential secret detected (value redacted)',
          });
        }
      }
    }
  }
  return findings;
}

function hasGitleaks() {
  const res = spawnSync('gitleaks', ['version'], { encoding: 'utf8' });
  return res.status === 0;
}

function runGitleaksScan() {
  if (!hasGitleaks()) {
    console.warn('[secret-scan] gitleaks binary not found on PATH; relying on built-in scanner (install gitleaks for full Git history entropy scanning).');
    return { ran: false, ok: true };
  }

  const configPath = path.join(repoRoot, '.gitleaks.toml');
  const baseArgs = ['git', '--redact', '--no-banner'];
  if (fs.existsSync(configPath)) baseArgs.push('--config', configPath);

  if (mode === 'staged') {
    baseArgs.push('--staged');
  } else if (mode === 'push') {
    // Scan commits not yet on upstream if upstream exists; otherwise scan full history
    const upstream = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], true);
    if (upstream.status === 0 && upstream.stdout.trim()) {
      const range = `${upstream.stdout.trim()}..HEAD`;
      const pending = git(['rev-list', '--count', range], true).stdout.trim();
      if (pending === '0') {
        console.log('[secret-scan] No unpushed commits to scan with gitleaks.');
        return { ran: true, ok: true };
      }
      baseArgs.push('--log-opts', range);
    }
  }

  const res = spawnSync('gitleaks', baseArgs, { cwd: repoRoot, encoding: 'utf8' });
  if (res.status !== 0) {
    console.error('[secret-scan] Gitleaks detected potential secret(s) (redacted summary):');
    const summaryLines = `${res.stdout || ''}\n${res.stderr || ''}`
      .split(/\r?\n/)
      .filter((l) => /RuleID:|File:|Line:|leaks found|Finding:/i.test(l) && !/Secret:/i.test(l));
    for (const l of summaryLines) console.error('  ', l.trim());
    return { ran: true, ok: false };
  }
  return { ran: true, ok: true };
}

try {
  const files = getTargetFiles();
  const builtinFindings = runBuiltinScan(files);
  const gitleaksRes = runGitleaksScan();

  if (builtinFindings.length > 0 || !gitleaksRes.ok) {
    console.error(`\n[secret-scan] BLOCKED (${mode} mode): Secret or sensitive file violation detected!`);
    for (const f of builtinFindings) {
      console.error(`  - [${f.type}:${f.rule}] ${f.file}${f.line ? `:${f.line}` : ''} — ${f.detail}`);
    }
    console.error('\nAction required:');
    console.error('  1. Remove the secret or sensitive file from staged changes / commit.');
    console.error('  2. Keep real values ONLY in local ignored .env files or hosting secret stores.');
    console.error('  3. If a real secret was ever committed or pushed, revoke and rotate it immediately.');
    process.exit(1);
  }

  console.log(`[secret-scan] PASS (${mode} mode): ${files.length} file(s) checked${gitleaksRes.ran ? ' + gitleaks verified' : ''}, 0 secrets found.`);
} catch (err) {
  console.error(`[secret-scan] ERROR: ${err.message}`);
  process.exit(1);
}
