import { createRootRoute, createRoute, createRouter, Navigate, redirect } from "@tanstack/react-router";
import { Shell } from "./components/shell";
import { ChatEmpty, ChatLayout } from "./routes/chat";
import { ChatPage } from "./routes/chat-page";
import { ImplementEmpty, ImplementLayout } from "./routes/implement";
import { ItemPage } from "./routes/item-page";
import { OverviewPage } from "./routes/overview";
import {
  ChatRedirect,
  ItemRedirect,
  ReviewRedirect,
  SectionRedirect,
  WorkspaceGate,
} from "./routes/redirects";
import { ReviewEmpty, ReviewLayout } from "./routes/review";
import { ReviewPage } from "./routes/review-page";
import { SettingsPage } from "./routes/settings";

const rootRoute = createRootRoute({
  component: Shell,
  notFoundComponent: () => <Navigate to="/overview" replace />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/overview" });
  },
});

const overviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "overview",
  component: OverviewPage,
});

// ---------- one workspace ----------

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "w/$workspaceId",
  component: WorkspaceGate,
});
const workspaceIndexRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/w/$workspaceId/implement", params });
  },
});

const implementRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "implement",
  component: ImplementLayout,
});
const implementIndexRoute = createRoute({
  getParentRoute: () => implementRoute,
  path: "/",
  component: ImplementEmpty,
});
const itemRoute = createRoute({ getParentRoute: () => implementRoute, path: "$itemId", component: ItemPage });

const reviewRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "review",
  component: ReviewLayout,
});
const reviewIndexRoute = createRoute({
  getParentRoute: () => reviewRoute,
  path: "/",
  component: ReviewEmpty,
});
const prRoute = createRoute({ getParentRoute: () => reviewRoute, path: "$prId", component: ReviewPage });

const chatRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "chat", component: ChatLayout });
const chatIndexRoute = createRoute({ getParentRoute: () => chatRoute, path: "/", component: ChatEmpty });
const chatPageRoute = createRoute({ getParentRoute: () => chatRoute, path: "$chatId", component: ChatPage });

// ---------- short links (notifications, older bookmarks) ----------

const legacyImplementRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "implement",
  component: () => <SectionRedirect section="implement" />,
});
const legacyItemRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "implement/$itemId",
  component: ItemRedirect,
});
const legacyReviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "review",
  component: () => <SectionRedirect section="review" />,
});
const legacyPrRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "review/$prId",
  component: ReviewRedirect,
});
const legacyChatRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "chat/$chatId",
  component: ChatRedirect,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "settings",
  component: SettingsPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  overviewRoute,
  workspaceRoute.addChildren([
    workspaceIndexRoute,
    implementRoute.addChildren([implementIndexRoute, itemRoute]),
    reviewRoute.addChildren([reviewIndexRoute, prRoute]),
    chatRoute.addChildren([chatIndexRoute, chatPageRoute]),
  ]),
  legacyImplementRoute,
  legacyItemRoute,
  legacyReviewRoute,
  legacyPrRoute,
  legacyChatRoute,
  settingsRoute,
]);

export const router = createRouter({ routeTree, defaultPreload: false });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
