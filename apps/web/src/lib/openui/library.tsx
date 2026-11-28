import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const TextContent = defineComponent({
  name: "TextContent",
  description: "A paragraph of plain text. Size is small, default or large.",
  props: z.object({
    text: z.string(),
    size: z.enum(["small", "default", "large"]).optional(),
  }),
  component: ({ props }) => (
    <p className={props.size === "large" ? "text-xl font-semibold tracking-tight" : props.size === "small" ? "text-muted-foreground text-xs" : "text-sm leading-relaxed"}>
      {props.text}
    </p>
  ),
});

const Tag = defineComponent({
  name: "Tag",
  description: "A short label such as a platform, hook type or status.",
  props: z.object({ text: z.string() }),
  component: ({ props }) => <Badge variant="secondary">{props.text}</Badge>,
});

const Metric = defineComponent({
  name: "Metric",
  description: "One headline number with a label and an optional note.",
  props: z.object({ label: z.string(), value: z.string(), note: z.string().optional() }),
  component: ({ props }) => (
    <div>
      <p className="text-muted-foreground mb-1 text-sm">{props.label}</p>
      <p className="text-3xl leading-none font-semibold tabular-nums">{props.value}</p>
      {props.note ? <p className="text-muted-foreground mt-1 text-xs">{props.note}</p> : null}
    </div>
  ),
});

const DataTable = defineComponent({
  name: "DataTable",
  description: "A table. columns is the header row. rows is a list of rows, each a list of strings in column order.",
  props: z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.string())) }),
  component: ({ props }) => (
    <Table>
      <TableHeader>
        <TableRow>
          {props.columns.map((c) => (
            <TableHead key={c}>{c}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {props.rows.map((row, i) => (
          <TableRow key={`${i}-${row.join("|")}`}>
            {row.map((cell, j) => (
              <TableCell key={`${j}-${cell}`}>{cell}</TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ),
});

const BarChart = defineComponent({
  name: "BarChart",
  description: "Horizontal bars comparing values. labels and values line up by index. unit is an optional suffix such as x or %.",
  props: z.object({ labels: z.array(z.string()), values: z.array(z.number()), unit: z.string().optional() }),
  component: ({ props }) => {
    const max = Math.max(1, ...props.values);
    return (
      <ul className="space-y-2">
        {props.labels.map((label, i) => {
          const value = props.values[i] ?? 0;
          return (
            <li key={`${i}-${label}`} className="grid grid-cols-[8rem_1fr_4rem] items-center gap-3 text-sm">
              <span className="truncate">{label}</span>
              <span className="bg-secondary h-2 rounded-full">
                <span className="bg-primary block h-full rounded-full" style={{ width: `${Math.max(2, (value / max) * 100)}%` }} />
              </span>
              <span className="text-right tabular-nums">
                {Number(value.toFixed(2))}
                {props.unit ?? ""}
              </span>
            </li>
          );
        })}
      </ul>
    );
  },
});

const PostCard = defineComponent({
  name: "PostCard",
  description: "A collected social post: platform, author, a short text excerpt, an engagement score and the link.",
  props: z.object({
    platform: z.string(),
    author: z.string(),
    text: z.string(),
    engagement: z.number(),
    url: z.string(),
  }),
  component: ({ props }) => (
    <div className="bg-card space-y-2 rounded-lg border p-4 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">
          @{props.author} <span className="text-muted-foreground font-normal">on {props.platform}</span>
        </span>
        <span className="text-muted-foreground font-mono text-xs">{props.engagement.toLocaleString("en")} pts</span>
      </div>
      <p className="text-muted-foreground line-clamp-4 whitespace-pre-wrap">{props.text}</p>
      <a href={props.url} target="_blank" rel="noreferrer" className="text-primary text-xs underline-offset-4 hover:underline">
        Open post
      </a>
    </div>
  ),
});

const Leaf = [TextContent, Tag, Metric, DataTable, BarChart, PostCard] as const;

const Panel = defineComponent({
  name: "Panel",
  description: "A titled card that groups related content. Use it for each section of an answer.",
  props: z.object({
    children: z.array(z.union(Leaf.map((c) => c.ref) as [typeof TextContent.ref, typeof Tag.ref, ...(typeof Metric.ref)[]])),
    title: z.string().optional(),
  }),
  component: ({ props, renderNode }) => (
    <Card>
      {props.title ? (
        <CardHeader>
          <CardTitle className="text-lg">{props.title}</CardTitle>
        </CardHeader>
      ) : null}
      <CardContent className="space-y-4">{renderNode(props.children)}</CardContent>
    </Card>
  ),
});

const Stack = defineComponent({
  name: "Stack",
  description: "Vertical layout that holds panels and other blocks. Always the root.",
  props: z.object({
    children: z.array(z.union([Panel.ref, ...Leaf.map((c) => c.ref)] as [typeof Panel.ref, typeof TextContent.ref, ...(typeof Metric.ref)[]])),
  }),
  component: ({ props, renderNode }) => <div className="space-y-5">{renderNode(props.children)}</div>,
});

export const library = createLibrary({
  root: "Stack",
  components: [Stack, Panel, ...Leaf],
  componentGroups: [
    { name: "Layout", components: ["Stack", "Panel"], notes: ["- Start with Stack. Put each topic in its own Panel."] },
    {
      name: "Content",
      components: ["TextContent", "Tag", "Metric", "DataTable", "BarChart", "PostCard"],
      notes: [
        "- Use PostCard for any post you cite. Copy its url exactly from tool results.",
        "- Use BarChart to compare a few numbers, DataTable for lists with several columns.",
      ],
    },
  ],
});
