import type {
  AddReviewBody,
  Bootstrap,
  Chat,
  ChatEvent,
  CreateChatBody,
  CreateItemBody,
  CreateWorkspaceBody,
  InteractionResponse,
  Item,
  NewRoundBody,
  OpenBody,
  OpenUrlBody,
  ReviewDetail,
  ReviewPr,
  Settings,
  StartReviewBody,
  SwitchModeBody,
  ThreadId,
  UpdateChatBody,
  UpdateItemBody,
  UpdateWorkspaceBody,
  Workspace,
} from "@sf/shared";
import { transport } from "./transport";

export interface ThreadPage {
  events: ChatEvent[];
  hasMore: boolean;
}

export type SettingsPatch = { [K in keyof Settings]?: Settings[K] };

const get = <T>(path: string) => transport().request<T>("GET", path);
const post = <T = unknown>(path: string, body?: unknown) => transport().request<T>("POST", path, body);
const patch = <T = unknown>(path: string, body: unknown) => transport().request<T>("PATCH", path, body);
const del = <T = unknown>(path: string) => transport().request<T>("DELETE", path);
const enc = encodeURIComponent;

export const THREAD_PAGE_SIZE = 150;

export const api = {
  bootstrap: () => get<Bootstrap>("/api/bootstrap"),

  threadEvents: (thread: ThreadId, before?: number, limit = THREAD_PAGE_SIZE) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before !== undefined) params.set("before", String(before));
    return get<ThreadPage>(`/api/threads/${enc(thread)}/events?${params}`);
  },

  createWorkspace: (body: CreateWorkspaceBody) => post<Workspace>("/api/workspaces", body),
  updateWorkspace: (id: string, body: UpdateWorkspaceBody) =>
    patch<Workspace>(`/api/workspaces/${enc(id)}`, body),
  deleteWorkspace: (id: string) => del(`/api/workspaces/${enc(id)}`),
  branches: async (id: string) => {
    const res = await get<string[] | { branches: string[] }>(`/api/workspaces/${enc(id)}/branches`);
    return Array.isArray(res) ? res : res.branches;
  },

  createItem: (body: CreateItemBody) => post<Item>("/api/items", body),
  updateItem: (id: string, body: UpdateItemBody) => patch<Item>(`/api/items/${enc(id)}`, body),
  switchMode: (id: string, body: SwitchModeBody) => post(`/api/items/${enc(id)}/mode`, body),
  sendItemMessage: (id: string, text: string) => post(`/api/items/${enc(id)}/messages`, { text }),
  stopItem: (id: string) => post(`/api/items/${enc(id)}/stop`),
  retryItem: (id: string) => post(`/api/items/${enc(id)}/retry`),
  archiveItem: (id: string) => post(`/api/items/${enc(id)}/archive`),
  requestReview: (id: string, reviewers: string[]) =>
    post<{ reviewers: string[] }>(`/api/items/${enc(id)}/request-review`, { reviewers }),

  respond: (id: string, body: InteractionResponse) => post(`/api/interactions/${enc(id)}/respond`, body),

  addReview: (body: AddReviewBody) => post<ReviewPr>("/api/reviews", body),
  reviewDetail: (id: string) => get<ReviewDetail>(`/api/reviews/${enc(id)}`),
  startReview: (id: string, body: StartReviewBody = {}) => post(`/api/reviews/${enc(id)}/start`, body),
  sendReviewMessage: (id: string, text: string) => post(`/api/reviews/${enc(id)}/messages`, { text }),
  newRound: (id: string, body: NewRoundBody) => post(`/api/reviews/${enc(id)}/new-round`, body),
  stopReview: (id: string) => post(`/api/reviews/${enc(id)}/stop`),
  dismissReview: (id: string) => del(`/api/reviews/${enc(id)}`),

  createChat: (body: CreateChatBody) => post<Chat>("/api/chats", body),
  updateChat: (id: string, body: UpdateChatBody) => patch<Chat>(`/api/chats/${enc(id)}`, body),
  sendChatMessage: (id: string, text: string) => post(`/api/chats/${enc(id)}/messages`, { text }),
  stopChat: (id: string) => post(`/api/chats/${enc(id)}/stop`),
  archiveChat: (id: string) => del(`/api/chats/${enc(id)}`),

  open: (body: OpenBody) => post("/api/open", body),
  openUrl: (body: OpenUrlBody) => post("/api/open-url", body),

  updateSettings: (body: SettingsPatch) => patch<Settings>("/api/settings", body),
  refreshHealth: () => post("/api/health/refresh"),
  pollNow: () => post("/api/poll"),
};
