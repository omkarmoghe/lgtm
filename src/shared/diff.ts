import type { ReviewSide } from "./models";

export type DiffLineType = "context" | "addition" | "deletion";

export type DiffLine = {
  type: DiffLineType;
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
};

export type DiffHunk = {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  header: string;
  lines: DiffLine[];
};

export type DiffFile = {
  path: string;
  oldPath: string | null;
  status: "added" | "deleted" | "modified" | "renamed";
  additions: number;
  deletions: number;
  binary: boolean;
  hunks: DiffHunk[];
};

type MutableDiffFile = DiffFile & { path: string };

function stripGitPrefix(path: string): string | null {
  if (path === "/dev/null") return null;
  if (path.startsWith("a/") || path.startsWith("b/")) return path.slice(2);
  return path;
}

function finishFile(files: DiffFile[], file: MutableDiffFile | null) {
  if (!file) return;
  if (file.oldPath === null && file.hunks.length > 0 && file.status === "modified") {
    file.status = "added";
  }
  if (file.path === "" && file.oldPath) {
    file.path = file.oldPath;
    file.status = "deleted";
  }
  files.push(file);
}

export function parseUnifiedDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: MutableDiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldLine = 0;
  let newLine = 0;
  let renameFrom: string | null = null;
  let renameTo: string | null = null;

  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("diff --git ")) {
      finishFile(files, file);
      const headerMatch = line.match(/^diff --git a\/(.*?) b\/(.*)$/);
      file = {
        path: headerMatch?.[2] ?? "",
        oldPath: headerMatch?.[1] ?? null,
        status: "modified",
        additions: 0,
        deletions: 0,
        binary: false,
        hunks: [],
      };
      hunk = null;
      renameFrom = null;
      renameTo = null;
      continue;
    }

    if (!file) continue;

    if (line.startsWith("new file mode")) {
      file.status = "added";
      continue;
    }
    if (line.startsWith("deleted file mode")) {
      file.status = "deleted";
      continue;
    }
    if (line.startsWith("rename from ")) {
      renameFrom = line.slice("rename from ".length);
      continue;
    }
    if (line.startsWith("rename to ")) {
      renameTo = line.slice("rename to ".length);
      file.path = renameTo;
      file.oldPath = renameFrom;
      file.status = "renamed";
      continue;
    }
    if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) {
      file.binary = true;
      continue;
    }
    if (line.startsWith("--- ")) {
      file.oldPath = stripGitPrefix(line.slice(4));
      continue;
    }
    if (line.startsWith("+++ ")) {
      file.path = stripGitPrefix(line.slice(4)) ?? "";
      continue;
    }

    const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/);
    if (hunkMatch) {
      oldLine = Number(hunkMatch[1]);
      newLine = Number(hunkMatch[3]);
      hunk = {
        oldStart: oldLine,
        oldLines: hunkMatch[2] ? Number(hunkMatch[2]) : 1,
        newStart: newLine,
        newLines: hunkMatch[4] ? Number(hunkMatch[4]) : 1,
        header: hunkMatch[5].trim(),
        lines: [],
      };
      file.hunks.push(hunk);
      continue;
    }

    if (!hunk || line.startsWith("\\ No newline at end of file")) continue;

    const content = line.slice(1);
    if (line.startsWith("+")) {
      hunk.lines.push({ type: "addition", content, newLineNumber: newLine });
      file.additions += 1;
      newLine += 1;
    } else if (line.startsWith("-")) {
      hunk.lines.push({ type: "deletion", content, oldLineNumber: oldLine });
      file.deletions += 1;
      oldLine += 1;
    } else if (line.startsWith(" ")) {
      hunk.lines.push({
        type: "context",
        content,
        oldLineNumber: oldLine,
        newLineNumber: newLine,
      });
      oldLine += 1;
      newLine += 1;
    }
  }

  finishFile(files, file);
  return files;
}

export function canCommentOnLine(file: DiffFile, line: number, side: ReviewSide): boolean {
  return file.hunks.some((hunk) =>
    hunk.lines.some((diffLine) => {
      if (side === "RIGHT") {
        return diffLine.newLineNumber === line && diffLine.type !== "deletion";
      }
      return diffLine.oldLineNumber === line && diffLine.type !== "addition";
    }),
  );
}
