import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  buildReleaseNotes,
  filterNoteworthyCommits,
  MIN_PRS_FOR_COMMIT_NOTES,
  parseCommitType,
  shouldListCommits,
} from "../../scripts/release-notes.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const releaseWorkflow = readFileSync(path.join(repoRoot, ".github/workflows/release.yml"), "utf8");

const commits = [
  { sha: "1111111aaaaaaa", subject: "feat(editor): add duplicate block action" },
  { sha: "2222222bbbbbbb", subject: "docs: describe release notes flow" },
  { sha: "3333333ccccccc", subject: "fix(api): return 404 for missing bot" },
  { sha: "4444444ddddddd", subject: "chore: bump dependencies" },
  { sha: "5555555eeeeeee", subject: "test(editor): cover duplicate action" },
];

const prs = [
  { number: 12, title: "Add duplicate block action" },
  { number: 13, title: "Document release notes flow" },
];

describe("parseCommitType", () => {
  it("reads the conventional commit type from the subject", () => {
    expect(parseCommitType("feat(editor): add action")).toBe("feat");
    expect(parseCommitType("docs: update guide")).toBe("docs");
    expect(parseCommitType("fix!: drop legacy API")).toBe("fix");
    expect(parseCommitType("FEAT: shouty")).toBe("feat");
  });

  it("returns null for subjects that are not conventional commits", () => {
    expect(parseCommitType("Update AGENTS.md")).toBeNull();
    expect(parseCommitType("Merge pull request #14 from feat/x")).toBeNull();
    expect(parseCommitType("")).toBeNull();
  });
});

describe("filterNoteworthyCommits", () => {
  it("keeps only feat and docs commits", () => {
    expect(filterNoteworthyCommits(commits).map((commit) => commit.sha)).toEqual([
      "1111111aaaaaaa",
      "2222222bbbbbbb",
    ]);
  });
});

describe("shouldListCommits", () => {
  it("is true only when the release has fewer than 3 PRs", () => {
    expect(MIN_PRS_FOR_COMMIT_NOTES).toBe(3);
    expect(shouldListCommits(0)).toBe(true);
    expect(shouldListCommits(2)).toBe(true);
    expect(shouldListCommits(3)).toBe(false);
    expect(shouldListCommits(5)).toBe(false);
  });
});

describe("buildReleaseNotes", () => {
  it("lists PR titles and feat/docs commits when there are fewer than 3 PRs", () => {
    const notes = buildReleaseNotes({ prs, commits });

    expect(notes).toContain("## Pull requests");
    expect(notes).toContain("* Add duplicate block action (#12)");
    expect(notes).toContain("* Document release notes flow (#13)");
    expect(notes).toContain("## Commits");
    expect(notes).toContain("* feat(editor): add duplicate block action (1111111)");
    expect(notes).toContain("* docs: describe release notes flow (2222222)");
    expect(notes).not.toContain("fix(api): return 404 for missing bot");
    expect(notes).not.toContain("chore: bump dependencies");
    expect(notes).not.toContain("test(editor): cover duplicate action");
  });

  it("omits the commit list when there are 3 or more PRs", () => {
    const manyPrs = [...prs, { number: 14, title: "Fix bot lookup" }];
    const notes = buildReleaseNotes({ prs: manyPrs, commits });

    expect(notes).toContain("## Pull requests");
    expect(notes).toContain("* Fix bot lookup (#14)");
    expect(notes).not.toContain("## Commits");
    expect(notes).not.toContain("feat(editor): add duplicate block action");
  });

  it("lists only notable commits when there are no PRs", () => {
    const notes = buildReleaseNotes({ prs: [], commits });

    expect(notes).not.toContain("## Pull requests");
    expect(notes).toContain("## Commits");
    expect(notes).toContain("feat(editor): add duplicate block action");
  });

  it("falls back to a placeholder when there is nothing to list", () => {
    expect(buildReleaseNotes({ prs: [], commits: [] })).toBe("No release notes.");
  });
});

describe("Release workflow", () => {
  it("generates notes through the release-notes script instead of gh --generate-notes", () => {
    expect(releaseWorkflow).toContain("node scripts/release-notes.mjs > release-notes.md");
    expect(releaseWorkflow).not.toContain("--generate-notes");
  });
});
