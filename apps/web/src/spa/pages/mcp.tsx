import { useLoaderData } from "react-router";
import { Download } from "lucide-react";
import { createTokenAction, revokeTokenAction, type TokenState } from "@/app/actions";
import type { loadMcp } from "@/app/data";
import { ActionForm, useServerAction } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { SubmitButton } from "@/components/submit-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { timeAgo } from "@/lib/format";

export function McpPage() {
  const { endpoint, tokens, tools } = useLoaderData<Awaited<ReturnType<typeof loadMcp>>>();
  const [state, action] = useServerAction<TokenState>(createTokenAction, {});
  const now = new Date();

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Connect an AI assistant</CardTitle>
          <CardDescription>
            Daybook speaks MCP, so Claude, Cursor and other assistants can read your tasks and briefs, search the posts it collected, and mark a task posted. They see only your data.
          </CardDescription>
          <CardAction>
            <Button asChild variant="outline" size="sm">
              <a href="/mcp.txt" download="mcp.txt">
                <Download />
                Download mcp.txt
              </a>
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="space-y-2">
          <Label htmlFor="endpoint">Server address</Label>
          <div className="flex gap-2">
            <Input id="endpoint" readOnly value={endpoint} className="font-mono text-sm" />
            <CopyButton value={endpoint} />
          </div>
          <p className="text-muted-foreground text-xs">
            mcp.txt has the install steps for Claude Code, Claude Desktop and Cursor, and explains every tool. Hand it to the assistant too.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>API tokens</CardTitle>
          <CardDescription>A token lets a tool act as you. Make one per tool, and revoke it when you stop using that tool. Up to 5.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form action={action} className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1 space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" placeholder="Claude Code on my laptop" maxLength={60} required />
            </div>
            <SubmitButton pendingLabel="Making…">Create token</SubmitButton>
          </form>

          {state.error ? (
            <Alert variant="destructive">
              <AlertDescription>{state.error}</AlertDescription>
            </Alert>
          ) : null}

          {state.token ? (
            <Alert>
              <AlertTitle>Copy your token now</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>It is shown only once. Daybook keeps just a fingerprint, so it cannot show it again.</p>
                <div className="flex w-full gap-2">
                  <Input
                    readOnly
                    value={state.token}
                    className="min-w-0 flex-1 font-mono text-xs"
                    aria-label="New token"
                    onFocus={(e) => {
                      e.currentTarget.select();
                    }}
                  />
                  <CopyButton value={state.token} />
                </div>
              </AlertDescription>
            </Alert>
          ) : null}

          {tokens.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Starts with</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Last used</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {tokens.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">{t.name}</TableCell>
                    <TableCell className="font-mono text-xs">{t.prefix}…</TableCell>
                    <TableCell className="text-muted-foreground text-sm">{timeAgo(t.createdAt, now)}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">{t.lastUsedAt ? timeAgo(t.lastUsedAt, now) : "Never"}</TableCell>
                    <TableCell className="text-right">
                      <ActionForm action={revokeTokenAction}>
                        <input type="hidden" name="id" value={t.id} />
                        <SubmitButton variant="outline" size="sm" pendingLabel="Revoking…">
                          Revoke
                        </SubmitButton>
                      </ActionForm>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-muted-foreground text-sm">No tokens yet.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What the assistant can do</CardTitle>
          <CardDescription>
            {tools.length} tools. {tools.filter((t) => t.readOnly).length} only read. The ones marked as changing data are the ones to approve by hand if your assistant asks.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tool</TableHead>
                <TableHead>What it does</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tools.map((t) => (
                <TableRow key={t.name}>
                  <TableCell className="align-top font-mono text-xs whitespace-nowrap">
                    {t.name} {t.readOnly ? null : <Badge variant="secondary">changes data</Badge>}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm whitespace-normal">{t.description}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
