import { createRootRoute, createRoute, createRouter, Navigate, redirect } from "@tanstack/react-router";
import { Shell } from "./components/shell";
import { ImplementEmpty, ImplementLayout } from "./routes/implement";
import { ItemPage } from "./routes/item-page";
import { OverviewPage } from "./routes/overview";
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

const implementRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "implement",
  component: ImplementLayout,
});
const implementIndexRoute = createRoute({
  getParentRoute: () => implementRoute,
  path: "/",
  component: ImplementEmpty,
});
const itemRoute = createRoute({ getParentRoute: () => implementRoute, path: "$itemId", component: ItemPage });

const reviewRoute = createRoute({ getParentRoute: () => rootRoute, path: "review", component: ReviewLayout });
const reviewIndexRoute = createRoute({
  getParentRoute: () => reviewRoute,
  path: "/",
  component: ReviewEmpty,
});
const prRoute = createRoute({ getParentRoute: () => reviewRoute, path: "$prId", component: ReviewPage });

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "settings",
  component: SettingsPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  overviewRoute,
  implementRoute.addChildren([implementIndexRoute, itemRoute]),
  reviewRoute.addChildren([reviewIndexRoute, prRoute]),
  settingsRoute,
]);

export const router = createRouter({ routeTree, defaultPreload: false });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
