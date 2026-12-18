export interface ReleaseCommit {
  sha: string;
  subject: string;
}

export interface ReleasePr {
  number: number;
  title: string;
}

export const MIN_PRS_FOR_COMMIT_NOTES: number;
export const NOTEWORTHY_COMMIT_TYPES: readonly string[];

export function parseCommitType(subject: string): string | null;
export function shouldListCommits(prCount: number): boolean;
export function filterNoteworthyCommits(commits: ReleaseCommit[]): ReleaseCommit[];
export function buildReleaseNotes(input: { prs: ReleasePr[]; commits: ReleaseCommit[] }): string;
