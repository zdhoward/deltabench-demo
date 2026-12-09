/**
 * Build-time data pull script (S2/S4).
 *
 * Reads the static demo dataset from either:
 *   1. Local directory: DEMO_DATA_DIR or sibling ../deltabench-demo-data/data
 *   2. Private GitHub data repo (Cloudflare Pages build):
 *      DEMO_DATA_REPO (e.g. owner/data-repo) + DEMO_DATA_TOKEN (read-only PAT)
 *
 * Bundles the dataset into src/generated/demo-bundle.json so the built static
 * SPA works 100% offline with zero runtime API requests.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_FILE = path.join(ROOT, "src", "generated", "demo-bundle.json");

function resolveDataDir() {
  if (process.env.DEMO_DATA_DIR) {
    const dir = path.resolve(process.env.DEMO_DATA_DIR);
    if (!existsSync(path.join(dir, "manifest.json"))) {
      throw new Error(`DEMO_DATA_DIR missing manifest.json: ${dir}`);
    }
    return { dataDir: dir, cleanup: () => {} };
  }

  const repo = process.env.DEMO_DATA_REPO;
  const token = process.env.DEMO_DATA_TOKEN;
  if (repo && token) {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "deltabench-data-"));
    const cloneUrl = `https://x-access-token:${token}@github.com/${repo}.git`;
    try {
      execFileSync("git", ["clone", "--depth", "1", cloneUrl, tmp], {
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      rmSync(tmp, { recursive: true, force: true });
      throw new Error(`Failed to clone data repository ${repo} (check DEMO_DATA_TOKEN)`);
    }
    const dataDir = path.join(tmp, "data");
    if (!existsSync(path.join(dataDir, "manifest.json"))) {
      rmSync(tmp, { recursive: true, force: true });
      throw new Error(`Cloned repository ${repo} missing data/manifest.json`);
    }
    return {
      dataDir,
      cleanup: () => rmSync(tmp, { recursive: true, force: true }),
    };
  }

  const sibling = path.resolve(ROOT, "..", "deltabench-demo-data", "data");
  if (existsSync(path.join(sibling, "manifest.json"))) {
    return { dataDir: sibling, cleanup: () => {} };
  }

  throw new Error(
    "Could not locate demo data. Provide sibling ../deltabench-demo-data/data, set DEMO_DATA_DIR, or set DEMO_DATA_REPO + DEMO_DATA_TOKEN.",
  );
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, "utf8"));
}

const { dataDir, cleanup } = resolveDataDir();
try {
  const manifest = readJson(path.join(dataDir, "manifest.json"));
  const personas = manifest.personas.map((entry) => {
    const pDir = path.join(dataDir, "personas", entry.id);
    return {
      meta: readJson(path.join(pDir, "meta.json")),
      fillsCsv: readFileSync(path.join(pDir, "fills.csv"), "utf8"),
      journal: readJson(path.join(pDir, "journal.json")),
      cash: readJson(path.join(pDir, "cash.json")),
      bars: readJson(path.join(pDir, "bars.json")),
    };
  });

  const samples = manifest.samples.map((s) => ({
    ...s,
    content: readFileSync(path.join(dataDir, "samples", s.fileName), "utf8"),
  }));

  const bundle = {
    schemaVersion: manifest.schemaVersion,
    barProvenance: manifest.barProvenance,
    personas,
    samples,
  };

  mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, `${JSON.stringify(bundle)}\n`, "utf8");
  console.log(
    `pull-demo-data: bundled ${personas.length} personas and ${samples.length} sample CSVs -> src/generated/demo-bundle.json`,
  );
} finally {
  cleanup();
}
