"use client";

import { RouterProvider, createBrowserRouter } from "react-router";
import { adminLoader, healthLoader, mcpLoader, meLoader, nicheLoader, performanceLoader, playbookLoader, todayLoader } from "@/spa/loaders";
import { AdminPage } from "@/spa/pages/admin";
import { AskPage } from "@/spa/pages/ask";
import { HealthPage } from "@/spa/pages/health";
import { McpPage } from "@/spa/pages/mcp";
import { NichePage } from "@/spa/pages/niche";
import { PerformancePage } from "@/spa/pages/performance";
import { PlaybookPage } from "@/spa/pages/playbook";
import { TodayPage } from "@/spa/pages/today";
import { NotFound, RouteError, Shell, ShellSkeleton } from "@/spa/shell";

const router = createBrowserRouter([
  {
    path: "/",
    Component: Shell,
    loader: meLoader,
    HydrateFallback: ShellSkeleton,
    ErrorBoundary: RouteError,
    children: [
      { index: true, loader: todayLoader, Component: TodayPage },
      { path: "niche", loader: nicheLoader, Component: NichePage },
      { path: "ask", Component: AskPage },
      { path: "performance", loader: performanceLoader, Component: PerformancePage },
      { path: "playbook", loader: playbookLoader, Component: PlaybookPage },
      { path: "health", loader: healthLoader, Component: HealthPage },
      { path: "mcp", loader: mcpLoader, Component: McpPage },
      { path: "admin", loader: adminLoader, Component: AdminPage },
      { path: "*", Component: NotFound },
    ],
  },
]);

export default function SpaApp() {
  return <RouterProvider router={router} />;
}
