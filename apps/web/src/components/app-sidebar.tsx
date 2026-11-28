"use client";

import type { ComponentProps } from "react";
import { Link } from "react-router";
import { BookOpen, CalendarCheck, ChartColumn, HeartPulse, LogOut, NotebookPen, Sparkles, Target } from "lucide-react";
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

export function AppSidebar(props: ComponentProps<typeof Sidebar>) {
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
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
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
