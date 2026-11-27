import { Chat } from "@/components/chat";

export default function AskPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <section className="reveal mb-10">
        <p className="eyebrow mb-3">Ask</p>
        <h1 className="display text-6xl leading-[0.95]">Ask your own data.</h1>
        <p className="text-muted-foreground mt-4 max-w-lg text-sm">
          The assistant reads your collected posts, your results and your playbook. It cannot change anything.
        </p>
      </section>
      <Chat />
    </div>
  );
}
