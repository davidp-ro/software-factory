import "./styles.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { queryClient } from "./lib/cache";
import { setTransport } from "./lib/transport";
import { router } from "./router";

async function start() {
  if (import.meta.env.VITE_MOCK === "1") {
    const { mockTransport } = await import("./mock/transport");
    setTransport(mockTransport);
  }
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
}

void start();
