import Link from "next/link";
import type { ReactNode } from "react";
import { logoutAction } from "@/app/actions";
import { Button } from "@/components/ui/button";

const NAV = [
  { href: "/", label: "Today" },
  { href: "/niche", label: "Niche" },
  { href: "/performance", label: "Performance" },
  { href: "/playbook", label: "Playbook" },
  { href: "/ask", label: "Ask" },
  { href: "/health", label: "Health" },
] as const;

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl px-6 pb-24">
      <header className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 py-7">
        <Link href="/" className="display text-3xl leading-none">
          Daybook
        </Link>
        <nav aria-label="Main" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          {NAV.map((item, i) => (
            <Link key={item.href} href={item.href} className="group hover:text-signal transition-colors">
              <span className="text-muted-foreground group-hover:text-signal mr-1.5 font-mono text-[0.65rem]">0{i + 1}</span>
              {item.label}
            </Link>
          ))}
          <form action={logoutAction}>
            <Button type="submit" variant="ghost" size="xs">
              Sign out
            </Button>
          </form>
        </nav>
      </header>
      <div className="rule" />
      <main className="pt-10">{children}</main>
    </div>
  );
}
