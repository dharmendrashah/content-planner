import type { ReactNode } from "react";
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

export function StatCard({ label, value, badge, note }: { label: string; value: ReactNode; badge?: ReactNode; note?: ReactNode }) {
  return (
    <Card className="@container/card from-primary/5 to-card bg-gradient-to-t shadow-xs dark:bg-card">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">{value}</CardTitle>
        {badge ? <CardAction>{badge}</CardAction> : null}
      </CardHeader>
      {note ? <CardFooter className="text-muted-foreground hidden text-sm sm:flex">{note}</CardFooter> : null}
    </Card>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 @5xl/main:grid-cols-4 @5xl/main:gap-4">{children}</div>;
}
