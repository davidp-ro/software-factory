import { EventEmitter } from "node:events";
import type { StreamMessage } from "@sf/shared";

const emitter = new EventEmitter();
emitter.setMaxListeners(100);

export const bus = {
  publish(message: StreamMessage) {
    emitter.emit("message", message);
  },
  subscribe(listener: (message: StreamMessage) => void): () => void {
    emitter.on("message", listener);
    return () => emitter.off("message", listener);
  },
};
