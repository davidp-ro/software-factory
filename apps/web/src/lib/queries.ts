import type { Bootstrap, Chat, Interaction, Item, ReviewPr, ThreadId } from "@sf/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { api, type ThreadPage } from "./api";
import { keys, mergeEvents, queryClient } from "./cache";
import { live } from "./live";

export function bootstrapQuery() {
  return { queryKey: keys.bootstrap, queryFn: api.bootstrap };
}

/** Reads a slice of the bootstrap cache. Only used below the bootstrap gate, so data is always present. */
export function useBoot<T>(select: (b: Bootstrap) => T): T {
  const { data } = useQuery({ ...bootstrapQuery(), select });
  return data as T;
}

const selectItems = (b: Bootstrap) => b.items;
const selectReviews = (b: Bootstrap) => b.reviews;
const selectChats = (b: Bootstrap) => b.chats;
const selectWorkspaces = (b: Bootstrap) => b.workspaces;
const selectHealth = (b: Bootstrap) => b.health;
const selectSettings = (b: Bootstrap) => b.settings;
const selectModels = (b: Bootstrap) => b.models;
const selectPlugins = (b: Bootstrap) => b.installedPlugins;
const selectDeviceUser = (b: Bootstrap) => b.deviceUser;

export const useItems = () => useBoot(selectItems);
export const useReviews = () => useBoot(selectReviews);
export const useChats = () => useBoot(selectChats);
export const useWorkspaces = () => useBoot(selectWorkspaces);
export const useHealth = () => useBoot(selectHealth);
export const useSettings = () => useBoot(selectSettings);
export const useModels = () => useBoot(selectModels);
export const useInstalledPlugins = () => useBoot(selectPlugins);
export const useDeviceUser = () => useBoot(selectDeviceUser);

export function useItem(id: string): Item | undefined {
  return useBoot(useCallback((b: Bootstrap) => b.items.find((i) => i.id === id), [id]));
}

export function useReview(id: string): ReviewPr | undefined {
  return useBoot(useCallback((b: Bootstrap) => b.reviews.find((r) => r.id === id), [id]));
}

export function useChat(id: string): Chat | undefined {
  return useBoot(useCallback((b: Bootstrap) => b.chats.find((c) => c.id === id), [id]));
}

export function useWorkspace(id: string | undefined) {
  return useBoot(useCallback((b: Bootstrap) => b.workspaces.find((w) => w.id === id), [id]));
}

/** The folder a thread's agent works in: a worktree, a PR checkout or the repository. */
export function useThreadRoot({
  kind,
  id,
}: {
  kind: "item" | "review" | "chat" | "workspace";
  id: string;
}): string | null {
  return useBoot(
    useCallback(
      (b: Bootstrap) => {
        if (kind === "item") return b.items.find((i) => i.id === id)?.worktreePath ?? null;
        if (kind === "review") return b.reviews.find((r) => r.id === id)?.worktreePath ?? null;
        const ws = kind === "workspace" ? id : b.chats.find((c) => c.id === id)?.workspaceId;
        return b.workspaces.find((w) => w.id === ws)?.repoPath ?? null;
      },
      [kind, id],
    ),
  );
}

export function useInteraction(id: string): Interaction | undefined {
  return useBoot(useCallback((b: Bootstrap) => b.interactions.find((i) => i.id === id), [id]));
}

export interface NeedsYouCounts {
  items: number;
  reviews: number;
  chats: number;
  total: number;
}

const zero = (): NeedsYouCounts => ({ items: 0, reviews: 0, chats: 0, total: 0 });

/** Everything waiting on you, overall and per workspace. */
export function useNeedsYou(): { total: number; byWorkspace: Record<string, NeedsYouCounts> } {
  return useBoot(
    useCallback((b: Bootstrap) => {
      const byWorkspace: Record<string, NeedsYouCounts> = {};
      const add = (ws: string, key: "items" | "reviews" | "chats", n: number) => {
        if (!n) return;
        const c = byWorkspace[ws] ?? zero();
        c[key] += n;
        c.total += n;
        byWorkspace[ws] = c;
      };
      for (const i of b.items) if (!i.archivedAt) add(i.workspaceId, "items", i.needsYou);
      for (const r of b.reviews) add(r.workspaceId, "reviews", r.needsYou);
      for (const c of b.chats) add(c.workspaceId, "chats", c.needsYou);
      const total = Object.values(byWorkspace).reduce((n, c) => n + c.total, 0);
      return { total, byWorkspace };
    }, []),
  );
}

export const NO_NEEDS: NeedsYouCounts = zero();

export function useReviewDetail(id: string) {
  return useQuery({ queryKey: keys.review(id), queryFn: () => api.reviewDetail(id) });
}

export function useBranches(workspaceId: string | undefined) {
  return useQuery({
    queryKey: keys.branches(workspaceId ?? ""),
    queryFn: () => api.branches(workspaceId!),
    enabled: !!workspaceId,
    staleTime: 60_000,
  });
}

export function useThread(thread: ThreadId) {
  const query = useQuery({
    queryKey: keys.thread(thread),
    queryFn: async (): Promise<ThreadPage> => {
      const page = await api.threadEvents(thread);
      const newest = page.events.at(-1)?.seq ?? 0;
      const missed = live.recentEvents(thread).filter((e) => e.seq > newest);
      return { ...page, events: mergeEvents(page.events, missed) };
    },
    gcTime: 10 * 60_000,
  });
  const [loadingOlder, setLoadingOlder] = useState(false);

  const loadOlder = useCallback(async () => {
    const key = keys.thread(thread);
    const cur = queryClient.getQueryData<ThreadPage>(key);
    const oldest = cur?.events[0]?.seq;
    if (!cur?.hasMore || oldest === undefined) return;
    setLoadingOlder(true);
    try {
      const page = await api.threadEvents(thread, oldest);
      queryClient.setQueryData<ThreadPage>(key, (p) =>
        p ? { events: mergeEvents(page.events, p.events), hasMore: page.hasMore } : p,
      );
    } catch (err) {
      toastError(err);
    } finally {
      setLoadingOlder(false);
    }
  }, [thread]);

  return { ...query, loadOlder, loadingOlder };
}

export function toastError(err: unknown) {
  toast.error(err instanceof Error ? err.message : String(err));
}

/** A mutation that reports failures as toasts; state changes arrive over the stream. */
export function useAction<A extends unknown[]>(fn: (...args: A) => Promise<unknown>, success?: string) {
  const m = useMutation({
    mutationFn: (args: A) => fn(...args),
    onError: toastError,
    onSuccess: () => {
      if (success) toast.success(success);
    },
  });
  return {
    /** Resolves to whether the request succeeded. */
    run: (...args: A) =>
      m.mutateAsync(args).then(
        () => true,
        () => false,
      ),
    pending: m.isPending,
  };
}
