// Generates the body of the GitHub release description for the Release workflow.
//
// When the release contains fewer than 3 merged pull requests, the notes list
// both the PR titles and the notable commits (feat/docs) from the release
// range. With 3 or more PRs, the standard GitHub generated notes (PR titles)
// are used instead.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const MIN_PRS_FOR_COMMIT_NOTES = 3;
export const NOTEWORTHY_COMMIT_TYPES = ["feat", "docs"];

export function parseCommitType(subject) {
  const match = /^([a-zA-Z]+)(?:\([^)]*\))?!?:/.exec(subject.trim());
  return match ? match[1].toLowerCase() : null;
}

export function shouldListCommits(prCount) {
  return prCount < MIN_PRS_FOR_COMMIT_NOTES;
}

export function filterNoteworthyCommits(commits) {
  return commits.filter((commit) => {
    const type = parseCommitType(commit.subject);
    return type !== null && NOTEWORTHY_COMMIT_TYPES.includes(type);
  });
}

export function buildReleaseNotes({ prs, commits }) {
  const lines = [];
  if (prs.length > 0) {
    lines.push("## Pull requests", "");
    for (const pr of prs) {
      lines.push(`* ${pr.title} (#${pr.number})`);
    }
  }
  const notableCommits = shouldListCommits(prs.length) ? filterNoteworthyCommits(commits) : [];
  if (notableCommits.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push("## Commits", "");
    for (const commit of notableCommits) {
      lines.push(`* ${commit.subject} (${commit.sha.slice(0, 7)})`);
    }
  }
  if (lines.length === 0) {
    lines.push("No release notes.");
  }
  return lines.join("\n");
}

function findPreviousTag(targetSha) {
  try {
    return execFileSync(
      "git",
      ["describe", "--tags", "--abbrev=0", "--match", "v*", `${targetSha}^`],
      { encoding: "utf8" },
    ).trim();
  } catch {
    return null;
  }
}

function listCommits(previousTag, targetSha) {
  const range = previousTag ? `${previousTag}..${targetSha}` : targetSha;
  const output = execFileSync("git", ["log", "--format=%H%x1f%s", range], {
    encoding: "utf8",
  });
  return output
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      const [sha = "", subject = ""] = line.split("\x1f");
      return { sha, subject };
    });
}

function apiHeaders(token) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

async function fetchMergedPrs({ repo, token, commits }) {
  const headers = apiHeaders(token);
  const byNumber = new Map();
  for (const commit of commits) {
    const response = await fetch(
      `https://api.github.com/repos/${repo}/commits/${commit.sha}/pulls`,
      { headers },
    );
    if (!response.ok) {
      throw new Error(`GitHub API ${response.status} for commit ${commit.sha}`);
    }
    const pulls = await response.json();
    for (const pr of pulls) {
      if (pr.merged_at && !byNumber.has(pr.number)) {
        byNumber.set(pr.number, { number: pr.number, title: pr.title });
      }
    }
    // 3 or more PRs switch to the standard GitHub notes, so we can stop early.
    if (byNumber.size >= MIN_PRS_FOR_COMMIT_NOTES) break;
  }
  return [...byNumber.values()].sort((a, b) => a.number - b.number);
}

async function generateGitHubNotes({ repo, token, tag, targetSha, previousTag }) {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/generate-notes`, {
    method: "POST",
    headers: { ...apiHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: tag,
      target_commitish: targetSha,
      ...(previousTag ? { previous_tag_name: previousTag } : {}),
    }),
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status} while generating release notes`);
  }
  const data = await response.json();
  return data.body ?? "";
}

async function main() {
  const token = process.env["GH_TOKEN"];
  const repo = process.env["GITHUB_REPOSITORY"];
  const tag = process.env["TAG"];
  const targetSha = process.env["TARGET_SHA"] || "HEAD";
  if (!token || !repo || !tag) {
    throw new Error("GH_TOKEN, GITHUB_REPOSITORY and TAG environment variables are required");
  }

  const previousTag = findPreviousTag(targetSha);
  const commits = listCommits(previousTag, targetSha);

  let prs;
  try {
    prs = await fetchMergedPrs({ repo, token, commits });
  } catch (error) {
    console.error(`Falling back to generated notes: ${error.message}`);
  }

  const notes =
    prs && shouldListCommits(prs.length)
      ? buildReleaseNotes({ prs, commits })
      : await generateGitHubNotes({ repo, token, tag, targetSha, previousTag });
  process.stdout.write(`${notes}\n`);
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
