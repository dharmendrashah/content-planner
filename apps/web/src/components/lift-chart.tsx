"use client";

import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";

export interface LiftPoint {
  readonly label: string;
  readonly detail: string;
  readonly multiple: number;
}

const config = {
  ahead: { label: "Beat your usual", color: "var(--primary)" },
  behind: { label: "Below your usual", color: "var(--muted-foreground)" },
} satisfies ChartConfig;

export function LiftChart({ data }: { data: readonly LiftPoint[] }) {
  const series = data.map((p) => ({ ...p, ahead: p.multiple >= 1 ? p.multiple : null, behind: p.multiple < 1 ? p.multiple : null }));
  return (
    <ChartContainer config={config} className="aspect-auto h-64 w-full">
      <BarChart data={series} margin={{ left: 4, right: 4 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
        <YAxis tickLine={false} axisLine={false} width={36} tickFormatter={(v: number) => `${v}x`} />
        <ChartTooltip
          cursor={false}
          content={<ChartTooltipContent hideLabel formatter={(value, _name, item) => `${(item.payload as LiftPoint).detail}: ${Number(value).toFixed(1)}x`} />}
        />
        <ReferenceLine y={1} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
        <Bar dataKey="ahead" stackId="lift" fill="var(--color-ahead)" radius={4} />
        <Bar dataKey="behind" stackId="lift" fill="var(--color-behind)" fillOpacity={0.5} radius={4} />
      </BarChart>
    </ChartContainer>
  );
}
