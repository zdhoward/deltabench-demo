/**
 * Public-repo hygiene scanner for deltabench-demo (S8).
 *
 * Scans the repository for secrets, internal filesystem paths, private
 * tracking/agent references, private repo URLs, and forbidden runtime
 * network calls inside src/. Exits non-zero on any finding.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "src/generated",
]);

const BINARY_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".woff",
  ".woff2",
  ".pdf",
]);

const PATTERNS = [
  {
    label: "possible secret or API token",
    regex:
      /\b(?:ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:live|test|proj)-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{30,}|AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)\b/,
  },
  {
    label: "Windows or macOS local user path",
    regex: /(?:[A-Z]:\\(?:Users|ZX)\\|\/Users\/[A-Za-z0-9._-]+\/|C:\/Users\/|S:\/ZX\/)/,
  },
  {
    label: "internal mission or harness reference",
    regex: new RegExp(
      [
        "\\bOpenRig\\b",
        "\\bOPR\\.\\d+\\.",
        "\\bmission-\\d+\\b",
        "\\bDB\\.1\\.0\\.\\d+\\b",
        "Global-Project-Management",
        "\\bAntigravity\\b",
        "\\bT3 Code\\b",
        "\\bSol 6\\.\\d\\b",
        "\\bGemini Neon\\b",
        "\\bOpus 5\\.\\d\\b",
      ].join("|"),
      "i",
    ),
  },
  {
    label: "private repository URL",
    regex: /(?:zdhoward\/deltabench(?:\.git|(?![-_a-zA-Z0-9]))|zdhoward\/deltabench-demo-data)/i,
  },
];

const NO_RUNTIME_FETCH = /\bfetch\s*\(/;

function walk(dir, relPrefix = "") {
  const files = [];
  for (const name of readdirSync(dir).sort()) {
    const rel = relPrefix ? `${relPrefix}/${name}` : name;
    if (SKIP_DIRS.has(name) || SKIP_DIRS.has(rel)) continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      files.push(...walk(full, rel));
    } else if (st.isFile()) {
      const ext = path.extname(name).toLowerCase();
      if (!BINARY_EXTS.has(ext) && rel !== "package-lock.json") {
        files.push({ rel, full });
      }
    }
  }
  return files;
}

const findings = [];
const allFiles = walk(ROOT);

for (const { rel, full } of allFiles) {
  if (rel === "scripts/hygiene-check.mjs") continue;
  const content = readFileSync(full, "utf8");
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const rule of PATTERNS) {
      if (rule.regex.test(line)) {
        findings.push(`${rel}:${i + 1} — ${rule.label}: ${line.trim().slice(0, 120)}`);
      }
    }
    if (rel.startsWith("src/") && !rel.endsWith(".test.ts") && NO_RUNTIME_FETCH.test(line)) {
      findings.push(`${rel}:${i + 1} — runtime fetch() forbidden in static demo: ${line.trim()}`);
    }
  }
}

if (findings.length > 0) {
  console.error(`Hygiene check FAILED (${findings.length} finding(s)):`);
  for (const f of findings) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(`Hygiene check PASSED: scanned ${allFiles.length} files — 0 findings.`);
