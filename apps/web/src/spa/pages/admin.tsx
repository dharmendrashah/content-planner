import { Navigate, useLoaderData } from "react-router";
import { setUserStatusAction } from "@/app/actions";
import type { loadAdmin } from "@/app/data";
import { ActionForm } from "@/components/action-form";
import { StatCard, StatGrid } from "@/components/stat-card";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { timeAgo } from "@/lib/format";

const STATUS_TONE = { active: "default", waiting: "secondary", suspended: "destructive" } as const;

export function AdminPage() {
  const data = useLoaderData<Awaited<ReturnType<typeof loadAdmin>>>();
  if (!data) return <Navigate to="/" replace />;
  const { users, totalSpentInr, globalBudgetInr, maxUsers } = data;
  const now = new Date();
  const active = users.filter((u) => u.status === "active").length;

  return (
    <>
      <StatGrid>
        <StatCard label="Active users" value={`${active} of ${maxUsers}`} note={`${users.filter((u) => u.status === "waiting").length} waiting`} />
        <StatCard
          label="Spent by everyone, last 24 hours"
          value={`₹${totalSpentInr.toFixed(2)}`}
          badge={<Badge variant={totalSpentInr >= globalBudgetInr ? "destructive" : "outline"}>of ₹{globalBudgetInr}</Badge>}
          note="Collection stops for all users at the limit"
        />
      </StatGrid>

      <Card>
        <CardHeader>
          <CardTitle>Everyone with an account</CardTitle>
          <CardDescription>Anyone who signs in with Authentik gets an account. Suspend one to stop their collection and sign-in. Admins come from the daybook-admins group.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead className="text-right">Spent, 24h</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    <div className="font-medium">{u.name ?? u.email}</div>
                    {u.name ? <div className="text-muted-foreground text-xs">{u.email}</div> : null}
                  </TableCell>
                  <TableCell className="space-x-1">
                    <Badge variant={STATUS_TONE[u.status]}>{u.status}</Badge>
                    {u.role === "admin" ? <Badge variant="outline">admin</Badge> : null}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">{u.lastSeenAt ? timeAgo(u.lastSeenAt, now) : "Never"}</TableCell>
                  <TableCell className="text-right tabular-nums">₹{u.spentInr.toFixed(2)}</TableCell>
                  <TableCell className="text-right">
                    {u.role === "admin" ? null : (
                      <ActionForm action={setUserStatusAction}>
                        <input type="hidden" name="id" value={u.id} />
                        <input type="hidden" name="status" value={u.status === "active" ? "suspended" : "active"} />
                        <SubmitButton variant="outline" size="sm" pendingLabel="Saving…">
                          {u.status === "suspended" ? "Reactivate" : u.status === "waiting" ? "Let in" : "Suspend"}
                        </SubmitButton>
                      </ActionForm>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
