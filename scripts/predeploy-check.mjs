import { execFileSync } from "child_process";

/**
 * Pre-deploy guard.
 *
 * Why this exists: on 19-Dec-2026 the live site was deployed from the working
 * directory with `vercel --prod` while 8 commits sat unpushed on one laptop.
 * The live site had code that existed nowhere else — no GitHub history, no
 * restorable backup. This script makes that state impossible to deploy.
 *
 * Blocks when:
 *   1. HEAD is not pushed to its upstream tracking branch
 *   2. Tracked files have uncommitted modifications
 *   3. origin's production branch is not an ancestor of HEAD
 * Warns (does not block) on untracked, non-ignored files — they cannot be
 * traced back to any commit.
 *
 * Usage:
 *   node scripts/predeploy-check.mjs
 *   npm run release
 */

const PRODUCTION_BRANCH = "master";

const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const GREEN = "\x1b[32m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

const failures = [];
const warnings = [];

function git(args, { allowFail = false } = {}) {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (error) {
    if (allowFail) return null;
    throw new Error(`git ${args.join(" ")} failed: ${error.stderr || error.message}`);
  }
}

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

// 1. Confirm we are inside a git work tree.
if (git(["rev-parse", "--is-inside-work-tree"], { allowFail: true }) !== "true") {
  console.error(`${RED}FAIL${RESET} Not inside a git repository. Refusing to deploy.`);
  process.exit(1);
}

const headSha = git(["rev-parse", "HEAD"]);
const headShort = headSha.slice(0, 7);
const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);

// 2. HEAD must be pushed to its upstream.
const upstream = git(
  ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
  { allowFail: true },
);

if (!upstream) {
  fail(
    `Branch "${branch}" has no upstream. Push it first: git push -u origin ${branch}`,
  );
} else {
  const ahead = Number(git(["rev-list", "--count", `@{u}..HEAD`]));
  if (ahead > 0) {
    fail(
      `${ahead} commit(s) on "${branch}" are not pushed to ${upstream}. ` +
        `Run: git push origin ${branch}`,
    );
  }

  // 3. Tracked modifications would ship un-reviewed, commit-less code.
  const dirtyTracked = git([
    "status",
    "--porcelain",
    "--untracked-files=no",
  ]);
  if (dirtyTracked) {
    const lines = dirtyTracked.split("\n").filter(Boolean);
    fail(
      `${lines.length} tracked file(s) have uncommitted changes:\n` +
        lines
          .slice(0, 10)
          .map((line) => `      ${line}`)
          .join("\n") +
        (lines.length > 10 ? `\n      ...and ${lines.length - 10} more` : "") +
        `\n    Commit and push them first.`,
    );
  }

  // 4. Never deploy a branch that is behind the production branch.
  const productionRef = `origin/${PRODUCTION_BRANCH}`;
  if (git(["rev-parse", "--verify", productionRef], { allowFail: true })) {
    const behind = Number(
      git(["rev-list", "--count", `HEAD..${productionRef}`]),
    );
    if (behind > 0) {
      fail(
        `HEAD is ${behind} commit(s) behind ${productionRef}. ` +
          `Pull and rebase before deploying.`,
      );
    }
  } else {
    warn(`${productionRef} not found locally. Run: git fetch origin`);
  }
}

// 5. Untracked files are unresolvable to a commit — warn only, since the
//    repo legitimately carries loose assets that .vercelignore filters out.
const untracked = git(["status", "--porcelain", "--untracked-files=normal"])
  .split("\n")
  .filter((line) => line.startsWith("??"))
  .map((line) => line.slice(3).trim());

if (untracked.length > 0) {
  warn(
    `${untracked.length} untracked file(s) will be uploaded but exist in no commit:\n` +
      untracked
        .slice(0, 5)
        .map((file) => `      ${file}`)
        .join("\n") +
      (untracked.length > 5 ? `\n      ...and ${untracked.length - 5} more` : ""),
  );
}

// Report.
for (const message of warnings) {
  console.log(`${YELLOW}WARN${RESET} ${message}`);
}

if (failures.length > 0) {
  for (const message of failures) {
    console.error(`${RED}FAIL${RESET} ${message}`);
  }
  console.error(
    `\n${RED}Deploy blocked.${RESET} ${DIM}The live site must always be reproducible from a pushed commit.${RESET}`,
  );
  process.exit(1);
}

console.log(
  `${GREEN}OK${RESET} ${branch} @ ${headShort} is clean and pushed to ${upstream}.`,
);
console.log(`${GREEN}OK${RESET} Safe to deploy.`);
