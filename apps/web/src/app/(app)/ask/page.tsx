import { Chat } from "@/components/chat";

export default function AskPage() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <p className="text-muted-foreground text-sm">The assistant reads your collected posts, your results and your playbook. It cannot change anything.</p>
      <Chat />
    </div>
  );
}
