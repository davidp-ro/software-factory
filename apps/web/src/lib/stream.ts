import { useEffect } from "react";
import { applyStreamMessage, keys, queryClient } from "./cache";
import { live } from "./live";
import { transport } from "./transport";

/** Keeps the query caches in sync with the daemon for as long as the app is mounted. */
export function useStream() {
  useEffect(() => {
    return transport().openStream({
      onMessage: applyStreamMessage,
      onOpen: ({ reconnect, resumed }) => {
        live.setConnected(true);
        if (!reconnect) return;
        live.reset();
        void queryClient.invalidateQueries({ queryKey: keys.bootstrap });
        void queryClient.invalidateQueries({ queryKey: keys.reviews });
        // Without Last-Event-ID replay, thread history may have gaps
        if (!resumed) void queryClient.invalidateQueries({ queryKey: keys.threads });
      },
      onError: () => live.setConnected(false),
    });
  }, []);
}
