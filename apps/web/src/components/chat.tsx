"use client";

import { Renderer } from "@openuidev/react-lang";
import { ArrowUp } from "lucide-react";
import { useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { library } from "@/lib/openui/library";

interface Message {
  readonly role: "user" | "assistant";
  readonly content: string;
}

const SUGGESTIONS = [
  "What is working on LinkedIn right now?",
  "How did my last posts do against my usual?",
  "What does my playbook say about hooks?",
];

export function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const send = async (question: string): Promise<void> => {
    const text = question.trim();
    if (!text || streaming) return;
    const history: Message[] = [...messages, { role: "user", content: text }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setError(null);
    setStreaming(true);
    abort.current = new AbortController();

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history }),
        signal: abort.current.signal,
      });
      if (!response.ok || !response.body) throw new Error(`The assistant returned status ${response.status}.`);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let answer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += decoder.decode(value, { stream: true });
        setMessages([...history, { role: "assistant", content: answer }]);
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setError(e instanceof Error ? e.message : "The assistant did not answer.");
      }
    } finally {
      setStreaming(false);
    }
  };

  return (
    <div className="space-y-6">
      {messages.length === 0 ? (
        <ul className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <li key={s}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void send(s);
                }}
              >
                {s}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <ol className="space-y-6">
        {messages.map((m, i) => (
          <li key={`${i}-${m.role}`}>
            {m.role === "user" ? (
              <div className="flex justify-end">
                <p className="bg-primary text-primary-foreground max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 text-sm">{m.content}</p>
              </div>
            ) : m.content ? (
              <Renderer response={m.content} library={library} isStreaming={streaming && i === messages.length - 1} />
            ) : (
              <p className="text-muted-foreground flex items-center gap-2 text-sm">
                <Spinner /> Looking through your data…
              </p>
            )}
          </li>
        ))}
      </ol>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <form
        className="bg-card sticky bottom-4 flex items-end gap-2 rounded-xl border p-2 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <Textarea
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(input);
            }
          }}
          rows={1}
          placeholder="Ask about your niche, your results or your playbook"
          aria-label="Question"
          className="min-h-10 resize-none border-0 shadow-none focus-visible:ring-0"
        />
        <Button type="submit" size="icon" disabled={streaming || input.trim().length === 0} aria-label="Send">
          <ArrowUp />
        </Button>
      </form>
    </div>
  );
}
