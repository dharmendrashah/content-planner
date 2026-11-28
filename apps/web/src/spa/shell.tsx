import type { CSSProperties } from "react";
import { Outlet, isRouteErrorResponse, useNavigation, useRouteError } from "react-router";
import { AppSidebar } from "@/components/app-sidebar";
import { SiteHeader } from "@/components/site-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

const sidebarOpen = (): boolean => !document.cookie.split("; ").includes("sidebar_state=false");

export function Shell() {
  const navigation = useNavigation();
  return (
    <SidebarProvider
      defaultOpen={sidebarOpen()}
      style={{ "--sidebar-width": "calc(var(--spacing) * 64)", "--header-height": "calc(var(--spacing) * 12)" } as CSSProperties}
    >
      <AppSidebar variant="inset" />
      <SidebarInset>
        <SiteHeader />
        {navigation.state === "loading" ? <div className="bg-primary/70 absolute inset-x-0 top-0 z-20 h-0.5 animate-pulse" role="progressbar" aria-label="Loading" /> : null}
        <div className="@container/main flex flex-1 flex-col gap-6 p-4 lg:p-6">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

/** Shown while the first page's data loads. */
export function ShellSkeleton() {
  return (
    <div className="flex min-h-svh">
      <div className="bg-sidebar hidden w-64 shrink-0 p-4 md:block">
        <Skeleton className="mb-6 h-8 w-32" />
        <div className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      </div>
      <div className="flex-1 space-y-6 p-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-32 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-96 rounded-xl" />
      </div>
    </div>
  );
}

export function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div className="mx-auto w-full max-w-xl p-6">
      <Alert variant="destructive">
        <AlertTitle>This page could not load</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{message}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              window.location.reload();
            }}
          >
            Reload
          </Button>
        </AlertDescription>
      </Alert>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="text-muted-foreground flex flex-1 items-center justify-center text-sm">
      <p>There is nothing at this address.</p>
    </div>
  );
}
