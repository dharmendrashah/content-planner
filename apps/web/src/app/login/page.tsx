import { LoginForm } from "@/components/login-form";

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
      <p className="eyebrow mb-4">Daybook</p>
      <h1 className="display mb-2 text-5xl leading-none">One post to make today.</h1>
      <p className="text-muted-foreground mb-10 text-sm">Sign in to see it.</p>
      <LoginForm />
    </main>
  );
}
