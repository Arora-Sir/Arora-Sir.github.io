import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OWNER = "Arora-Sir";
const DRY_RUN = process.argv.includes("--dry-run");
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");

const isPositiveInt = (value) =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

const formatStars = (count) =>
  `★ ${count.toLocaleString("en-US")} star${count === 1 ? "" : "s"}`;

async function fetchPublicStars(owner) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "arora-sir-star-sync",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(
      `https://api.github.com/users/${encodeURIComponent(owner)}/repos?per_page=100`,
      { headers, signal: controller.signal }
    );
    if (!res.ok) {
      console.warn(`GitHub API returned HTTP ${res.status}. Skipping update.`);
      return null;
    }
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      console.warn("GitHub API returned empty or unexpected payload. Skipping update.");
      return null;
    }
    const map = {};
    for (const repo of data) {
      if (!repo || typeof repo.name !== "string") continue;
      if (isPositiveInt(repo.stargazers_count)) {
        map[`${owner}/${repo.name}`] = repo.stargazers_count;
      }
    }
    return map;
  } catch (err) {
    console.warn(`Failed to reach GitHub API (${err.message}). Skipping update.`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function collectHtmlFiles(root) {
  const files = [path.join(root, "index.html")];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const candidate = path.join(root, entry.name, "index.html");
    if (fs.existsSync(candidate)) files.push(candidate);
  }
  return files;
}

function replaceIfChanged(filePath, transform, updates) {
  const original = fs.readFileSync(filePath, "utf8");
  const updated = transform(original);
  if (updated === original) return;
  const rel = path.relative(ROOT, filePath);
  updates.push(rel);
  if (!DRY_RUN) {
    fs.writeFileSync(filePath, updated, "utf8");
  }
}

async function main() {
  const starMap = await fetchPublicStars(OWNER);
  if (!starMap || Object.keys(starMap).length === 0) {
    return;
  }

  const updates = [];

  for (const filePath of collectHtmlFiles(ROOT)) {
    replaceIfChanged(
      filePath,
      (content) => {
        let out = content.replace(
          /(data-repo-stars="([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)"[^>]*>)([^<]*)(<)/g,
          (match, open, fullRepo, _inner, close) => {
            const count = starMap[fullRepo];
            if (!isPositiveInt(count)) return match;
            return `${open}${formatStars(count)}${close}`;
          }
        );

        if (path.basename(path.dirname(filePath)) === "darq-reborn") {
          const darqStars = starMap["Arora-Sir/DarQ-Reborn"];
          if (isPositiveInt(darqStars)) {
            out = out.replace(
              /Actively maintained, \d+\+ stars\./g,
              `Actively maintained, ${darqStars}+ stars.`
            );
          }
        }
        return out;
      },
      updates
    );
  }

  const readmePath = path.join(ROOT, "README.md");
  if (fs.existsSync(readmePath)) {
    replaceIfChanged(
      readmePath,
      (content) => {
        let out = content;
        const darqStars = starMap["Arora-Sir/DarQ-Reborn"];
        if (isPositiveInt(darqStars)) {
          out = out.replace(
            /(DarQ Reborn.*Actively maintained, )\d+(\+ stars\.)/g,
            `$1${darqStars}$2`
          );
        }
        const gravityStars = starMap["Arora-Sir/Gravity-Bridge"];
        if (isPositiveInt(gravityStars)) {
          out = out.replace(
            /(Gravity Bridge.*wireless file transfer\. )\d+(\+ stars\.)/g,
            `$1${gravityStars}$2`
          );
        }
        return out;
      },
      updates
    );
  }

  if (updates.length === 0) {
    console.log("All star counts are already up to date.");
    return;
  }

  console.log(`${DRY_RUN ? "[DRY RUN] Would update" : "Updated"} ${updates.length} file(s): ${updates.join(", ")}`);
}

main();
