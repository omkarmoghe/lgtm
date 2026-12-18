import type { PullRequestRef } from "./models";

const NAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,99})$/;

export function pullRequestKey(ref: PullRequestRef): string {
  return `${ref.owner}/${ref.repo}#${ref.number}`;
}

export function parseRepository(input: string): { owner: string; repo: string } | null {
  const match = input.trim().match(/^([^/\s]+)\/([^/\s]+)$/);
  if (!match) return null;
  const [, owner, repo] = match;
  if (!NAME_PATTERN.test(owner) || !NAME_PATTERN.test(repo)) return null;
  return { owner, repo };
}

export function parsePullRequestReference(
  input: string,
  defaultRepository?: string | null,
): PullRequestRef | null {
  const value = input.trim();
  if (!value) return null;

  if (/^\d+$/.test(value)) {
    if (!defaultRepository) return null;
    const repository = parseRepository(defaultRepository);
    return repository ? { ...repository, number: Number(value) } : null;
  }

  const shorthand = value.match(/^([^/\s]+)\/([^/\s]+)#(\d+)$/);
  if (shorthand) {
    const [, owner, repo, number] = shorthand;
    if (NAME_PATTERN.test(owner) && NAME_PATTERN.test(repo)) {
      return { owner, repo, number: Number(number) };
    }
    return null;
  }

  const pathReference = value.match(/^([^/\s]+)\/([^/\s]+)\/pull\/(\d+)$/);
  if (pathReference) {
    const [, owner, repo, number] = pathReference;
    if (NAME_PATTERN.test(owner) && NAME_PATTERN.test(repo)) {
      return { owner, repo, number: Number(number) };
    }
    return null;
  }

  try {
    const url = new URL(value);
    if (url.hostname !== "github.com") return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length !== 4 || parts[2] !== "pull" || !/^\d+$/.test(parts[3])) {
      return null;
    }
    const [owner, repo] = parts;
    if (!NAME_PATTERN.test(owner) || !NAME_PATTERN.test(repo)) return null;
    return { owner, repo, number: Number(parts[3]) };
  } catch {
    return null;
  }
}
