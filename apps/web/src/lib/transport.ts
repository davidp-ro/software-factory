import { CSRF_HEADER, type StreamMessage } from "@sf/shared";

export type Method = "GET" | "POST" | "PATCH" | "DELETE";

export interface StreamHandlers {
  onMessage: (msg: StreamMessage) => void;
  /** `resumed` is false when the stream had to be recreated and the server cannot replay missed events. */
  onOpen: (info: { reconnect: boolean; resumed: boolean }) => void;
  onError: () => void;
}

export interface Transport {
  request<T>(method: Method, path: string, body?: unknown): Promise<T>;
  openStream(handlers: StreamHandlers): () => void;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const RECREATE_DELAY_MS = 3000;

export const httpTransport: Transport = {
  async request<T>(method: Method, path: string, body?: unknown): Promise<T> {
    const mutating = method !== "GET";
    let res: Response;
    try {
      res = await fetch(path, {
        method,
        headers: mutating ? { [CSRF_HEADER]: "1", "content-type": "application/json" } : undefined,
        body: mutating ? JSON.stringify(body ?? {}) : undefined,
      });
    } catch {
      throw new ApiError("Can't reach the factory daemon", 0);
    }
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!res.ok) {
      const message =
        data && typeof data === "object" && "error" in data && typeof data.error === "string"
          ? data.error
          : `${res.status} ${res.statusText}`;
      throw new ApiError(message, res.status);
    }
    return data as T;
  },

  openStream({ onMessage, onOpen, onError }) {
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    let failed = false;
    let recreated = false;

    const connect = () => {
      source = new EventSource("/api/stream");
      source.onopen = () => {
        onOpen({ reconnect: failed, resumed: !recreated });
        failed = false;
        recreated = false;
      };
      source.onmessage = (e) => {
        let msg: StreamMessage;
        try {
          msg = JSON.parse(e.data) as StreamMessage;
        } catch {
          console.warn("Ignoring malformed stream message", e.data);
          return;
        }
        onMessage(msg);
      };
      source.onerror = () => {
        if (!failed) onError();
        failed = true;
        // EventSource retries on its own unless the connection was refused outright
        if (source?.readyState === EventSource.CLOSED && !closed) {
          source.close();
          recreated = true;
          timer = setTimeout(connect, RECREATE_DELAY_MS);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      source?.close();
    };
  },
};

let current: Transport = httpTransport;

export function setTransport(t: Transport) {
  current = t;
}

export function transport(): Transport {
  return current;
}
