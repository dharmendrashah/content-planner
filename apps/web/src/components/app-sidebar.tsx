"use client";

import type { ComponentProps } from "react";
import { Link } from "react-router";
import { BookOpen, CalendarCheck, ChartColumn, HeartPulse, LogOut, NotebookPen, Plug, ShieldCheck, Sparkles, Target } from "lucide-react";
import { logoutAction } from "@/app/actions";
import { NavMain, type NavItem } from "@/components/nav-main";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";

const WORK: readonly NavItem[] = [
  { title: "Today", url: "/", icon: CalendarCheck },
  { title: "Niche", url: "/niche", icon: Target },
  { title: "Ask", url: "/ask", icon: Sparkles },
];

const LEARN: readonly NavItem[] = [
  { title: "Performance", url: "/performance", icon: ChartColumn },
  { title: "Playbook", url: "/playbook", icon: BookOpen },
  { title: "Health", url: "/health", icon: HeartPulse },
];

const CONNECT: readonly NavItem[] = [{ title: "MCP", url: "/mcp", icon: Plug }];

const ADMIN: readonly NavItem[] = [{ title: "Users", url: "/admin", icon: ShieldCheck }];

export interface Me {
  readonly name: string;
  readonly email: string;
  readonly role: string;
}

export function AppSidebar({ me, ...props }: ComponentProps<typeof Sidebar> & { me: Me }) {
  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="data-[slot=sidebar-menu-button]:p-1.5!">
              <Link to="/">
                <NotebookPen className="size-5!" />
                <span className="text-base font-semibold">Daybook</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain label="Work" items={WORK} />
        <NavMain label="Learn" items={LEARN} />
        <NavMain label="Connect" items={CONNECT} />
        {me.role === "admin" ? <NavMain label="Admin" items={ADMIN} /> : null}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <div className="px-2 py-1.5 text-sm leading-tight">
              <div className="truncate font-medium">{me.name}</div>
              {me.name !== me.email ? <div className="text-muted-foreground truncate text-xs">{me.email}</div> : null}
            </div>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <form action={logoutAction}>
              <SidebarMenuButton type="submit">
                <LogOut />
                <span>Sign out</span>
              </SidebarMenuButton>
            </form>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
