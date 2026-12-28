import "./styles.css";
import { registerSW } from "virtual:pwa-register";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applyAppearance, cachedAppearance } from "./lib/appearance";
import { queryClient } from "./lib/cache";
import { handleExternalLinks } from "./lib/external";
import { setTransport } from "./lib/transport";
import { router } from "./router";

async function start() {
  applyAppearance(cachedAppearance());
  handleExternalLinks();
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

// With autoUpdate this reloads the page as soon as a new build takes over.
if (import.meta.env.PROD) registerSW({ immediate: true });

void start();
