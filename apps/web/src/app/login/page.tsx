import { NotebookPen } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const MESSAGES: Readonly<Record<string, string>> = {
  waiting: "Daybook is full right now. Your place is saved, and you will be let in when there is room. Try again later.",
  suspended: "This account has been suspended. Ask the person who runs Daybook.",
  email: "That email already belongs to a different account here. Sign in with the account you used first.",
  expired: "That sign-in took too long or was already used. Try again.",
  denied: "Sign-in was cancelled.",
  failed: "Sign-in did not work. Try again, and if it keeps failing, tell whoever runs Daybook.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const message = error ? (MESSAGES[error] ?? MESSAGES["failed"]) : null;
  return (
    <main className="bg-muted/40 flex min-h-svh flex-col items-center justify-center gap-6 p-6">
      <div className="flex items-center gap-2 text-lg font-semibold">
        <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-lg">
          <NotebookPen className="size-4" />
        </span>
        Daybook
      </div>
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle className="text-xl">Welcome back</CardTitle>
          <CardDescription>One post to make today on every platform. Sign in to see it.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {message ? (
            <Alert variant={error === "waiting" ? "default" : "destructive"}>
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          ) : null}
          <Button asChild className="w-full">
            <a href="/auth/login">Sign in with Elitale</a>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
