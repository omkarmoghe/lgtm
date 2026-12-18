import type { Migration } from "./database";

export const migrations: Migration[] = [
  {
    version: 1,
    name: "initial pull request tracking schema",
    sql: `
CREATE TABLE queries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  search_query TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  last_synced_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE repositories (
  id INTEGER PRIMARY KEY,
  owner TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL COLLATE NOCASE,
  UNIQUE (owner, name)
);

CREATE TABLE pull_requests (
  id INTEGER PRIMARY KEY,
  repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  number INTEGER NOT NULL CHECK (number > 0),
  source TEXT NOT NULL CHECK (source IN ('query', 'user')),
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'closed', 'merged')),
  is_draft INTEGER NOT NULL DEFAULT 0 CHECK (is_draft IN (0, 1)),
  author_login TEXT NOT NULL,
  labels_json TEXT NOT NULL DEFAULT '[]',
  body TEXT NOT NULL DEFAULT '',
  github_created_at TEXT NOT NULL,
  github_updated_at TEXT NOT NULL,
  merged_at TEXT,
  head_sha TEXT,
  head_ref TEXT,
  base_sha TEXT,
  base_ref TEXT,
  mergeable_state TEXT,
  additions INTEGER,
  deletions INTEGER,
  changed_files INTEGER,
  details_synced_at TEXT,
  files_synced_at TEXT,
  first_tracked_at TEXT NOT NULL,
  UNIQUE (repository_id, number)
);

CREATE INDEX pull_requests_github_updated_at_idx
ON pull_requests (github_updated_at DESC);

CREATE INDEX pull_requests_state_updated_at_idx
ON pull_requests (state, github_updated_at DESC);

CREATE TABLE pull_request_files (
  id INTEGER PRIMARY KEY,
  pull_request_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  previous_path TEXT,
  status TEXT NOT NULL CHECK (status IN (
    'added',
    'removed',
    'modified',
    'renamed',
    'copied',
    'changed',
    'unchanged'
  )),
  blob_sha TEXT,
  additions INTEGER NOT NULL DEFAULT 0 CHECK (additions >= 0),
  deletions INTEGER NOT NULL DEFAULT 0 CHECK (deletions >= 0),
  changes INTEGER NOT NULL DEFAULT 0 CHECK (changes >= 0),
  UNIQUE (pull_request_id, path)
);

CREATE TABLE pull_request_diffs (
  id INTEGER PRIMARY KEY,
  pull_request_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  base_sha TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  diff_text TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  UNIQUE (pull_request_id)
);

CREATE TABLE review_drafts (
  id INTEGER PRIMARY KEY,
  pull_request_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  event TEXT NOT NULL DEFAULT 'COMMENT' CHECK (event IN ('COMMENT', 'APPROVE', 'REQUEST_CHANGES')),
  body TEXT NOT NULL DEFAULT '',
  base_sha TEXT,
  head_sha TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (pull_request_id)
);

CREATE TABLE review_draft_comments (
  id INTEGER PRIMARY KEY,
  review_draft_id INTEGER NOT NULL REFERENCES review_drafts(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  line_number INTEGER NOT NULL CHECK (line_number > 0),
  side TEXT NOT NULL CHECK (side IN ('LEFT', 'RIGHT')),
  body TEXT NOT NULL CHECK (length(trim(body)) > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (review_draft_id, path, line_number, side)
);
`,
  },
];
