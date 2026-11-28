"use client";

import { useLocation } from "react-router";
import { ThemeToggle } from "@/components/theme-toggle";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

const TITLES: readonly (readonly [string, string])[] = [
  ["/niche", "Niche"],
  ["/ask", "Ask your data"],
  ["/performance", "Performance"],
  ["/playbook", "Playbook"],
  ["/health", "Health"],
  ["/mcp", "Connect an assistant"],
  ["/admin", "Users"],
];

export function SiteHeader() {
  const { pathname } = useLocation();
  const title = TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? "Today";
  return (
    <header className="flex h-(--header-height) shrink-0 items-center gap-2 border-b transition-[width,height] ease-linear">
      <div className="flex w-full items-center gap-1 px-4 lg:gap-2 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mx-2 data-[orientation=vertical]:h-4" />
        <h1 className="text-base font-medium">{title}</h1>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
