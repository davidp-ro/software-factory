import type { ReviewDecision } from "@sf/shared";
import { gh, ghGraphql, ghJson, git } from "../exec";

export interface RepoRef {
  owner: string;
  name: string;
}

// ---------- repo detection ----------

export async function detectRepo(repoPath: string) {
  const info = await ghJson<{
    name: string;
    owner: { login: string; __typename?: string };
    defaultBranchRef: { name: string } | null;
    isInOrganization: boolean;
  }>(["repo", "view", "--json", "name,owner,defaultBranchRef,isInOrganization"], { cwd: repoPath });
  return {
    owner: info.owner.login,
    name: info.name,
    defaultBranch: info.defaultBranchRef?.name ?? "main",
    ownerIsOrg: info.isInOrganization,
  };
}

export async function viewerLogin(): Promise<string> {
  const data = await ghGraphql<{ viewer: { login: string } }>("query { viewer { login } }");
  return data.viewer.login;
}

export async function remoteBranches(repoPath: string): Promise<string[]> {
  const out = await git(repoPath, ["ls-remote", "--heads", "origin"], { timeoutMs: 30_000 });
  return out
    .split("\n")
    .map((l) => l.split("\t")[1]?.replace("refs/heads/", ""))
    .filter((b): b is string => !!b)
    .sort();
}

// ---------- review inbox ----------

export interface InboxPr {
  id: string;
  number: number;
  title: string;
  url: string;
  isDraft: boolean;
  updatedAt: string;
  author: { login: string } | null;
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  reviewDecision: ReviewDecision | null;
}

const PR_FIELDS = `id number title url isDraft updatedAt state reviewDecision author { login } headRefName headRefOid baseRefName`;

/** Search strings for PRs awaiting the user's review. Their own PRs never count, even via a team request. */
export function inboxQueries(repo: RepoRef, teamSlug: string | null) {
  const base = `repo:${repo.owner}/${repo.name} is:pr is:open draft:false -author:@me`;
  return {
    qUser: `${base} user-review-requested:@me`,
    ...(teamSlug ? { qTeam: `${base} team-review-requested:${repo.owner}/${teamSlug}` } : {}),
  };
}

export const sameLogin = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Inbox results in priority order (personal requests first), deduplicated, without the user's own PRs. */
export function inboxEntries(
  inbox: { user: InboxPr[]; team: InboxPr[] },
  viewer: string | null,
): [InboxPr, "user" | "team"][] {
  const seen = new Set<number>();
  const out: [InboxPr, "user" | "team"][] = [];
  for (const [list, source] of [
    [inbox.user, "user"],
    [inbox.team, "team"],
  ] as const) {
    for (const pr of list) {
      if (seen.has(pr.number) || sameLogin(pr.author?.login, viewer)) continue;
      seen.add(pr.number);
      out.push([pr, source]);
    }
  }
  return out;
}

export async function reviewInbox(repo: RepoRef, teamSlug: string | null) {
  const vars = inboxQueries(repo, teamSlug);
  const withTeam = "qTeam" in vars;
  const query = `query($qUser: String!${withTeam ? ", $qTeam: String!" : ""}) {
    user: search(query: $qUser, type: ISSUE, first: 50) { nodes { ... on PullRequest { ${PR_FIELDS} } } }
    ${withTeam ? `team: search(query: $qTeam, type: ISSUE, first: 50) { nodes { ... on PullRequest { ${PR_FIELDS} } } }` : ""}
  }`;
  const data = await ghGraphql<{ user: { nodes: InboxPr[] }; team?: { nodes: InboxPr[] } }>(query, vars);
  return {
    user: data.user.nodes.filter((n) => n?.id),
    team: (data.team?.nodes ?? []).filter((n) => n?.id),
  };
}

export async function getPr(repo: RepoRef, number: number): Promise<InboxPr> {
  const data = await ghGraphql<{ repository: { pullRequest: InboxPr | null } }>(
    `query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) { pullRequest(number: $number) { ${PR_FIELDS} } }
    }`,
    { owner: repo.owner, name: repo.name, number },
  );
  if (!data.repository.pullRequest) throw new Error(`PR #${number} not found in ${repo.owner}/${repo.name}`);
  return data.repository.pullRequest;
}

/** Current state of PRs by GraphQL node id, in one request per 100. Unknown ids are left out. */
export async function prsByNodeId(ids: string[]): Promise<InboxPr[]> {
  const out: InboxPr[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const data = await ghGraphql<{ nodes: (InboxPr | null)[] }>(
      `query($ids: [ID!]!) { nodes(ids: $ids) { ... on PullRequest { ${PR_FIELDS} } } }`,
      { ids: ids.slice(i, i + 100) },
    );
    out.push(...data.nodes.filter((n): n is InboxPr => !!n?.id));
  }
  return out;
}

export async function prDetails(repo: RepoRef, number: number) {
  return ghJson<{
    title: string;
    body: string;
    author: { login: string };
    baseRefName: string;
    headRefName: string;
    headRefOid: string;
    additions: number;
    deletions: number;
    changedFiles: number;
  }>([
    "pr",
    "view",
    String(number),
    "-R",
    `${repo.owner}/${repo.name}`,
    "--json",
    "title,body,author,baseRefName,headRefName,headRefOid,additions,deletions,changedFiles",
  ]);
}

// ---------- PR snapshot (feedback) ----------

export interface SnapshotComment {
  id: string;
  body: string;
  createdAt: string;
  publishedAt: string | null;
  lastEditedAt: string | null;
  url: string;
  authorAssociation: string;
  author: { __typename: string; login: string } | null;
}

export interface SnapshotThread {
  id: string;
  isResolved: boolean;
  isOutdated: boolean;
  path: string;
  line: number | null;
  originalLine: number | null;
  comments: { nodes: SnapshotComment[] };
}

export interface SnapshotReview {
  id: string;
  state: string;
  body: string;
  submittedAt: string | null;
  url: string;
  authorAssociation: string;
  author: { __typename: string; login: string } | null;
}

export interface SnapshotContext {
  __typename: "CheckRun" | "StatusContext";
  id: string;
  name?: string;
  status?: string;
  conclusion?: string | null;
  detailsUrl?: string | null;
  checkSuite?: { workflowRun: { databaseId: number } | null } | null;
  context?: string;
  state?: string;
  targetUrl?: string | null;
  description?: string | null;
}

export interface PrSnapshot {
  id: string;
  number: number;
  url: string;
  title: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  isDraft: boolean;
  merged: boolean;
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  mergeable: string;
  mergeStateStatus: string;
  reviewDecision: string | null;
  reviewThreads: { nodes: SnapshotThread[] };
  reviews: { nodes: SnapshotReview[] };
  latestReviews: { nodes: { state: string; author: { __typename: string; login: string } | null }[] };
  reviewRequests: { nodes: { requestedReviewer: { __typename: string; login?: string } | null }[] };
  comments: { nodes: (SnapshotComment & { isMinimized: boolean })[] };
  commits: {
    nodes: {
      commit: {
        oid: string;
        statusCheckRollup: { state: string; contexts: { nodes: SnapshotContext[] } } | null;
      };
    }[];
  };
}

const SNAPSHOT_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      id number url title state isDraft merged headRefName headRefOid baseRefName mergeable mergeStateStatus reviewDecision
      reviewThreads(first: 100) {
        nodes {
          id isResolved isOutdated path line originalLine
          comments(first: 50) {
            nodes { id body createdAt publishedAt lastEditedAt url authorAssociation author { __typename login } }
          }
        }
      }
      reviews(last: 50) {
        nodes { id state body submittedAt url authorAssociation author { __typename login } }
      }
      latestReviews(first: 50) { nodes { state author { __typename login } } }
      reviewRequests(first: 50) { nodes { requestedReviewer { __typename ... on User { login } } } }
      comments(last: 100) {
        nodes { id body createdAt publishedAt lastEditedAt url isMinimized authorAssociation author { __typename login } }
      }
      commits(last: 1) {
        nodes { commit { oid statusCheckRollup { state contexts(first: 100) { nodes {
          __typename
          ... on CheckRun { id name status conclusion detailsUrl checkSuite { workflowRun { databaseId } } }
          ... on StatusContext { id context state targetUrl description }
        } } } } }
      }
    }
  }
}`;

export async function prSnapshot(repo: RepoRef, number: number): Promise<PrSnapshot> {
  const data = await ghGraphql<{ repository: { pullRequest: PrSnapshot | null } }>(SNAPSHOT_QUERY, {
    owner: repo.owner,
    name: repo.name,
    number,
  });
  if (!data.repository.pullRequest) throw new Error(`PR #${number} not found`);
  return data.repository.pullRequest;
}

// ---------- writes ----------

export async function createPr(opts: {
  cwd: string;
  repo: RepoRef;
  base: string;
  head: string;
  title: string;
  body: string;
}) {
  const out = await gh(
    [
      "pr",
      "create",
      "-R",
      `${opts.repo.owner}/${opts.repo.name}`,
      "--base",
      opts.base,
      "--head",
      opts.head,
      "--title",
      opts.title,
      "--body-file",
      "-",
    ],
    { cwd: opts.cwd, input: opts.body },
  );
  const url = out.trim().split("\n").pop()!.trim();
  const number = Number(url.split("/").pop());
  return { url, number };
}

export async function findPrForBranch(repo: RepoRef, branch: string) {
  const list = await ghJson<{ number: number; url: string; state: string; isDraft: boolean }[]>([
    "pr",
    "list",
    "-R",
    `${repo.owner}/${repo.name}`,
    "--head",
    branch,
    "--state",
    "all",
    "--json",
    "number,url,state,isDraft",
  ]);
  return list.find((p) => p.state === "OPEN") ?? list[0] ?? null;
}

/** Asks these users to review the PR; for someone who already reviewed, this re-requests it. */
export async function requestReviewers(repo: RepoRef, number: number, logins: string[]) {
  await gh(
    [
      "api",
      "-X",
      "POST",
      `repos/${repo.owner}/${repo.name}/pulls/${number}/requested_reviewers`,
      "--input",
      "-",
    ],
    {
      input: JSON.stringify({ reviewers: logins }),
    },
  );
}

export async function markReady(repo: RepoRef, number: number) {
  await gh(["pr", "ready", String(number), "-R", `${repo.owner}/${repo.name}`]);
}

export async function replyToThread(threadId: string, body: string) {
  const data = await ghGraphql<{ addPullRequestReviewThreadReply: { comment: { id: string; url: string } } }>(
    `mutation($t: ID!, $b: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $t, body: $b }) { comment { id url } } }`,
    { t: threadId, b: body },
  );
  return data.addPullRequestReviewThreadReply.comment;
}

export async function resolveThread(threadId: string) {
  await ghGraphql(
    `mutation($t: ID!) { resolveReviewThread(input: { threadId: $t }) { thread { id isResolved } } }`,
    {
      t: threadId,
    },
  );
}

export async function updatePrText(prNodeId: string, text: { title?: string; body: string }) {
  const data = await ghGraphql<{ updatePullRequest: { pullRequest: { url: string } } }>(
    `mutation($input: UpdatePullRequestInput!) { updatePullRequest(input: $input) { pullRequest { url } } }`,
    { input: { pullRequestId: prNodeId, body: text.body, ...(text.title ? { title: text.title } : {}) } },
  );
  return data.updatePullRequest.pullRequest;
}

export async function addComment(subjectId: string, body: string) {
  const data = await ghGraphql<{ addComment: { commentEdge: { node: { id: string; url: string } } } }>(
    `mutation($s: ID!, $b: String!) { addComment(input: { subjectId: $s, body: $b }) { commentEdge { node { id url } } } }`,
    { s: subjectId, b: body },
  );
  return data.addComment.commentEdge.node;
}

export async function viewerPendingReview(prNodeId: string): Promise<string | null> {
  const data = await ghGraphql<{
    node: {
      reviews: { nodes: { id: string; author: { login: string } | null; viewerDidAuthor: boolean }[] };
    };
  }>(
    `query($id: ID!) { node(id: $id) { ... on PullRequest { reviews(states: PENDING, first: 10) { nodes { id viewerDidAuthor author { login } } } } } }`,
    { id: prNodeId },
  );
  return data.node.reviews.nodes.find((r) => r.viewerDidAuthor)?.id ?? null;
}

export interface ReviewThreadInput {
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  startLine?: number;
  startSide?: "LEFT" | "RIGHT";
  body: string;
}

export async function submitReview(input: {
  pullRequestId: string;
  commitOID: string;
  event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT";
  body: string;
  threads: ReviewThreadInput[];
}) {
  const data = await ghGraphql<{
    addPullRequestReview: { pullRequestReview: { id: string; url: string; state: string } };
  }>(
    `mutation($input: AddPullRequestReviewInput!) { addPullRequestReview(input: $input) { pullRequestReview { id url state } } }`,
    { input },
  );
  return data.addPullRequestReview.pullRequestReview;
}

export interface PrFile {
  filename: string;
  status: string;
  patch?: string;
  previous_filename?: string;
}

export async function prFiles(repo: RepoRef, number: number): Promise<PrFile[]> {
  const out = await gh([
    "api",
    "--paginate",
    "--slurp",
    `repos/${repo.owner}/${repo.name}/pulls/${number}/files?per_page=100`,
  ]);
  return (JSON.parse(out) as PrFile[][]).flat();
}
