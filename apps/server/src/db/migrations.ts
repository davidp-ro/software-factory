export const migrations: string[] = [
  /* sql */ `
  CREATE TABLE workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    repo_path TEXT NOT NULL UNIQUE,
    gh_owner TEXT NOT NULL,
    gh_repo TEXT NOT NULL,
    owner_is_org INTEGER NOT NULL DEFAULT 0,
    default_base TEXT NOT NULL,
    review_team_slug TEXT,
    setup_script TEXT,
    copy_globs TEXT NOT NULL DEFAULT '[]',
    allow_rules TEXT NOT NULL DEFAULT '[]',
    linear_status_map TEXT NOT NULL DEFAULT '{"started":"In Progress","review":"In Review"}',
    created_at TEXT NOT NULL
  );

  CREATE TABLE items (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    linear_key TEXT NOT NULL,
    linear_url TEXT,
    title TEXT,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    status_reason TEXT,
    queued_mode TEXT,
    base_branch TEXT NOT NULL,
    branch TEXT,
    worktree_path TEXT,
    model TEXT,
    effort TEXT,
    prep_json TEXT,
    plan_md TEXT,
    plan_approved_at TEXT,
    pr_id TEXT,
    session_id TEXT,
    refinement_session_id TEXT,
    nudged INTEGER NOT NULL DEFAULT 0,
    guard_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    archived_at TEXT
  );
  CREATE UNIQUE INDEX items_active_key ON items(workspace_id, linear_key) WHERE archived_at IS NULL;

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    thread TEXT NOT NULL,
    role TEXT NOT NULL,
    parent_id TEXT,
    cwd TEXT NOT NULL,
    model TEXT,
    effort TEXT,
    permission_mode TEXT NOT NULL,
    run_state TEXT NOT NULL DEFAULT 'idle',
    started INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_activity_at TEXT NOT NULL,
    ended_at TEXT
  );
  CREATE INDEX sessions_thread ON sessions(thread);

  CREATE TABLE events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    thread TEXT NOT NULL,
    session_id TEXT,
    kind TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX events_thread ON events(thread, seq);

  CREATE TABLE interactions (
    id TEXT PRIMARY KEY,
    thread TEXT NOT NULL,
    session_id TEXT,
    kind TEXT NOT NULL,
    tool_use_id TEXT,
    request TEXT NOT NULL,
    status TEXT NOT NULL,
    response TEXT,
    created_at TEXT NOT NULL,
    answered_at TEXT,
    delivered_at TEXT
  );
  CREATE INDEX interactions_thread ON interactions(thread, status);

  CREATE TABLE prs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    node_id TEXT,
    number INTEGER NOT NULL,
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    author TEXT,
    source TEXT NOT NULL,
    request_active INTEGER NOT NULL DEFAULT 0,
    head_ref TEXT,
    head_sha TEXT,
    base_ref TEXT,
    state TEXT NOT NULL DEFAULT 'OPEN',
    is_draft INTEGER NOT NULL DEFAULT 0,
    merge_state TEXT,
    review_decision TEXT,
    checks_state TEXT,
    updated_at_gh TEXT,
    last_activity_at TEXT,
    next_poll_at TEXT,
    last_reviewed_sha TEXT,
    review_session_id TEXT,
    dismissed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (workspace_id, number, role)
  );

  CREATE TABLE review_rounds (
    id TEXT PRIMARY KEY,
    pr_id TEXT NOT NULL REFERENCES prs(id) ON DELETE CASCADE,
    round_no INTEGER NOT NULL,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    session_id TEXT,
    base_sha TEXT,
    head_sha TEXT,
    summary TEXT,
    suggested_verdict TEXT,
    draft_json TEXT,
    posted_review_id TEXT,
    posted_url TEXT,
    posted_verdict TEXT,
    posted_at TEXT,
    error TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE findings (
    id TEXT PRIMARY KEY,
    round_id TEXT NOT NULL REFERENCES review_rounds(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    severity TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    path TEXT,
    side TEXT,
    start_line INTEGER,
    line INTEGER,
    quoted_code TEXT,
    suggestion TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE gh_feedback (
    id TEXT PRIMARY KEY,
    pr_id TEXT NOT NULL REFERENCES prs(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    node_id TEXT NOT NULL,
    thread_id TEXT,
    author TEXT,
    author_type TEXT NOT NULL,
    association TEXT,
    path TEXT,
    line INTEGER,
    body TEXT NOT NULL,
    body_hash TEXT NOT NULL,
    url TEXT,
    extra TEXT,
    state TEXT NOT NULL,
    ignore_reason TEXT,
    batch_id TEXT,
    outcome_note TEXT,
    created_at_gh TEXT,
    seen_at TEXT NOT NULL,
    UNIQUE (pr_id, kind, node_id)
  );
  CREATE INDEX gh_feedback_state ON gh_feedback(pr_id, state);

  CREATE TABLE gh_batches (
    id TEXT PRIMARY KEY,
    pr_id TEXT NOT NULL REFERENCES prs(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    status TEXT NOT NULL,
    opened_at TEXT NOT NULL,
    quiet_deadline TEXT NOT NULL,
    hard_deadline TEXT NOT NULL,
    head_sha TEXT,
    human INTEGER NOT NULL DEFAULT 0,
    overview_url TEXT,
    finished_at TEXT
  );

  CREATE TABLE gh_outbound (
    id TEXT PRIMARY KEY,
    pr_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    target_id TEXT,
    created_node_id TEXT,
    idempotency_key TEXT NOT NULL UNIQUE,
    url TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX gh_outbound_node ON gh_outbound(created_node_id);

  CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    run_after TEXT NOT NULL,
    last_error TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  /* sql */ `
  CREATE TABLE chats (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    session_id TEXT,
    model TEXT,
    effort TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    archived_at TEXT
  );
  CREATE INDEX chats_workspace ON chats(workspace_id, updated_at);
  `,
  /* sql */ `
  ALTER TABLE prs ADD COLUMN reviewers_json TEXT;
  `,
  /* sql */ `
  ALTER TABLE review_rounds ADD COLUMN method TEXT NOT NULL DEFAULT 'standard';
  `,
  /* sql */ `
  CREATE TABLE items_next (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    linear_key TEXT,
    linear_url TEXT,
    title TEXT,
    description TEXT,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    status_reason TEXT,
    queued_mode TEXT,
    auto_advance INTEGER NOT NULL DEFAULT 1,
    base_branch TEXT NOT NULL,
    branch TEXT,
    worktree_path TEXT,
    model TEXT,
    effort TEXT,
    agent_by_hand INTEGER NOT NULL DEFAULT 0,
    prep_json TEXT,
    plan_md TEXT,
    plan_approved_at TEXT,
    pr_id TEXT,
    session_id TEXT,
    refinement_session_id TEXT,
    nudged INTEGER NOT NULL DEFAULT 0,
    guard_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    archived_at TEXT
  );
  INSERT INTO items_next (
    id, workspace_id, linear_key, linear_url, title, mode, status, status_reason, queued_mode, base_branch,
    branch, worktree_path, model, effort, prep_json, plan_md, plan_approved_at, pr_id, session_id,
    refinement_session_id, nudged, guard_json, created_at, updated_at, archived_at
  )
  SELECT
    id, workspace_id, linear_key, linear_url, title, mode, status, status_reason, queued_mode, base_branch,
    branch, worktree_path, model, effort, prep_json, plan_md, plan_approved_at, pr_id, session_id,
    refinement_session_id, nudged, guard_json, created_at, updated_at, archived_at
  FROM items;
  DROP TABLE items;
  ALTER TABLE items_next RENAME TO items;
  CREATE UNIQUE INDEX items_active_key ON items(workspace_id, linear_key) WHERE archived_at IS NULL;
  `,
];
