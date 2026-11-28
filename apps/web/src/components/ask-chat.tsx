"use client";

import { useChat } from "@ai-sdk/react";
import { Renderer } from "@openuidev/react-lang";
import { DefaultChatTransport, getToolName, isReasoningUIPart, isTextUIPart, isToolUIPart } from "ai";
import {
  ArrowUpIcon,
  BookOpenIcon,
  ChartColumnIcon,
  CircleCheckIcon,
  LoaderCircleIcon,
  MessageCircleDashedIcon,
  RotateCcwIcon,
  SearchIcon,
  SquareIcon,
  TrendingUpIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupText, InputGroupTextarea } from "@/components/ui/input-group";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import type { AskMessage } from "@/lib/ask-types";
import { PLATFORM_LABEL } from "@/lib/format";
import { library } from "@/lib/openui/library";

const STORAGE_KEY = "daybook.ask.v1";

const SUGGESTIONS = [
  "What is working on LinkedIn right now?",
  "How did my last posts do against my usual?",
  "What does my playbook say about hooks?",
  "Which topics are trending on X this week?",
];

const loadMessages = (): AskMessage[] => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as AskMessage[]) : [];
  } catch {
    return [];
  }
};

const saveMessages = (messages: readonly AskMessage[]): void => {
  try {
    if (messages.length === 0) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
  } catch {
    // Storage can be full or blocked. The chat still works without it.
  }
};

const field = (input: unknown, key: string): string | undefined => {
  if (typeof input !== "object" || input === null) return undefined;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
};

const platformName = (input: unknown): string => {
  const platform = field(input, "platform");
  return platform && platform in PLATFORM_LABEL ? PLATFORM_LABEL[platform as keyof typeof PLATFORM_LABEL] : "every platform";
};

const TOOLS: Record<string, { icon: ReactNode; running: (input: unknown) => string; done: (input: unknown, output: unknown) => string }> = {
  findSimilarPosts: {
    icon: <SearchIcon />,
    running: (i) => `Searching your collected posts for “${(field(i, "text") ?? "").slice(0, 50)}”`,
    done: (i, o) => `Found ${Array.isArray(o) ? o.length : 0} similar posts for “${(field(i, "text") ?? "").slice(0, 50)}”`,
  },
  getTrending: {
    icon: <TrendingUpIcon />,
    running: (i) => `Checking what is trending on ${platformName(i)}`,
    done: (i, o) => `Read ${Array.isArray(o) ? o.length : 0} trending posts on ${platformName(i)}`,
  },
  getOutcomes: {
    icon: <ChartColumnIcon />,
    running: () => "Reading how your posts performed",
    done: (_i, o) => `Read ${Array.isArray(o) ? o.length : 0} results from your posts`,
  },
  getPlaybook: { icon: <BookOpenIcon />, running: () => "Reading your playbook", done: () => "Read your playbook" },
};

const preview = (value: unknown): string => {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return text.length > 3000 ? `${text.slice(0, 3000)}\n…` : text;
};

type Part = AskMessage["parts"][number];

function Step({ part, live }: { part: Part; live: boolean }) {
  if (isReasoningUIPart(part)) {
    const running = part.state === "streaming";
    return (
      <TraceCollapsible defaultOpen={false}>
        <TraceCollapsibleTrigger>
          <TraceLine {...(running ? { status: "running" as const } : {})}>
            <TraceIcon>{running ? <LoaderCircleIcon className="animate-spin" /> : <CircleCheckIcon />}</TraceIcon>
            <TraceTitle>{running ? "Thinking" : "Thought it through"}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="whitespace-pre-wrap">{part.text}</TraceCollapsibleContent>
      </TraceCollapsible>
    );
  }

  if (!isToolUIPart(part)) return null;
  const name = getToolName(part);
  const tool = TOOLS[name];
  const icon = tool?.icon ?? <SearchIcon />;
  const input: unknown = part.input;

  if (part.state === "output-error") {
    return (
      <TraceLine status="error">
        <TraceIcon>
          <TriangleAlertIcon />
        </TraceIcon>
        <TraceTitle>Could not run {name}</TraceTitle>
      </TraceLine>
    );
  }

  if (part.state === "output-available") {
    return (
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>{icon}</TraceIcon>
            <TraceTitle>{tool ? tool.done(input, part.output) : `Ran ${name}`}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <pre className="bg-muted/50 max-h-64 overflow-auto rounded-md border p-3 font-mono text-xs whitespace-pre-wrap">{preview(part.output)}</pre>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    );
  }

  return (
    <TraceLine status={live ? "running" : "pending"}>
      <TraceIcon>{live ? <LoaderCircleIcon className="animate-spin" /> : icon}</TraceIcon>
      <TraceTitle>{tool ? tool.running(input) : `Running ${name}`}</TraceTitle>
    </TraceLine>
  );
}

function Assistant({ message, streaming }: { message: AskMessage; streaming: boolean }) {
  const steps = message.parts.filter((part) => isReasoningUIPart(part) || isToolUIPart(part));
  const texts = message.parts.filter(isTextUIPart);
  const hasAnswer = texts.some((part) => part.text.length > 0);

  return (
    <Message>
      <MessageContent className="w-full max-w-none gap-3">
        {steps.length > 0 ? (
          <Trace>
            {steps.map((part, index) => (
              <Step key={`${message.id}-step-${index}`} part={part} live={streaming} />
            ))}
          </Trace>
        ) : null}
        {texts.map((part, index) =>
          part.text ? <Renderer key={`${message.id}-text-${index}`} response={part.text} library={library} isStreaming={part.state === "streaming"} /> : null,
        )}
        {!hasAnswer && streaming && steps.length === 0 ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <LoaderCircleIcon className="size-4 animate-spin" /> Looking through your data…
          </p>
        ) : null}
      </MessageContent>
    </Message>
  );
}

export function AskChat() {
  const [initialMessages] = useState<AskMessage[]>(loadMessages);
  const transport = useMemo(() => new DefaultChatTransport({ api: "/api/chat" }), []);
  const { messages, sendMessage, setMessages, status, stop, regenerate, error, clearError } = useChat<AskMessage>({ messages: initialMessages, transport });
  const [input, setInput] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    if (!busy) saveMessages(messages);
  }, [messages, busy]);

  const send = (text: string): void => {
    const value = text.trim();
    if (!value || busy) return;
    void sendMessage({ text: value });
    setInput("");
  };

  const reset = (): void => {
    void stop();
    clearError();
    setMessages([]);
    setInput("");
  };

  return (
    <MessageScrollerProvider autoScroll>
      <div className="bg-card flex h-[calc(100svh-var(--header-height)-3rem)] min-h-[30rem] flex-col overflow-hidden rounded-xl border shadow-xs lg:h-[calc(100svh-var(--header-height)-4rem)]">
        <div className="flex items-start justify-between gap-4 border-b px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold">Ask your data</h2>
            <p className="text-muted-foreground text-sm">Reads your collected posts, your results and your playbook. It cannot change anything.</p>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Start a new chat" onClick={reset} disabled={messages.length === 0 && !busy}>
                <RotateCcwIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>New chat</TooltipContent>
          </Tooltip>
        </div>

        <div className="min-h-0 flex-1">
          {messages.length === 0 ? (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageCircleDashedIcon />
                </EmptyMedia>
                <EmptyTitle>What do you want to know?</EmptyTitle>
                <EmptyDescription>Ask about what is working in your niche, how your own posts did, or what your playbook says.</EmptyDescription>
              </EmptyHeader>
              <div className="flex max-w-xl flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((suggestion) => (
                  <Button
                    key={suggestion}
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      send(suggestion);
                    }}
                  >
                    {suggestion}
                  </Button>
                ))}
              </div>
            </Empty>
          ) : (
            <MessageScroller>
              <MessageScrollerViewport>
                <MessageScrollerContent aria-busy={busy} className="mx-auto max-w-3xl gap-6 px-5 py-6">
                  {messages.map((message, index) => {
                    const streaming = busy && index === messages.length - 1;
                    if (message.role === "user") {
                      return (
                        <MessageScrollerItem key={message.id} messageId={message.id} scrollAnchor>
                          <Message align="end">
                            <MessageContent>
                              <Bubble align="end" variant="muted">
                                <BubbleContent>{message.parts.filter(isTextUIPart).map((part) => part.text).join("")}</BubbleContent>
                              </Bubble>
                            </MessageContent>
                          </Message>
                        </MessageScrollerItem>
                      );
                    }
                    return (
                      <MessageScrollerItem key={message.id} messageId={message.id}>
                        <Assistant message={message} streaming={streaming} />
                      </MessageScrollerItem>
                    );
                  })}
                  {error ? (
                    <Alert variant="destructive">
                      <TriangleAlertIcon />
                      <AlertDescription className="flex items-center justify-between gap-3">
                        The assistant could not answer.
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            clearError();
                            void regenerate();
                          }}
                        >
                          Try again
                        </Button>
                      </AlertDescription>
                    </Alert>
                  ) : null}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          )}
        </div>

        <div className="border-t p-4">
          <form
            ref={formRef}
            className="mx-auto w-full max-w-3xl"
            onSubmit={(event) => {
              event.preventDefault();
              send(input);
            }}
          >
            <InputGroup>
              <InputGroupTextarea
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    formRef.current?.requestSubmit();
                  }
                }}
                placeholder="Ask about your niche, your results or your playbook"
                aria-label="Question"
                className="min-h-14"
              />
              <InputGroupAddon align="block-end" className="pt-1">
                <InputGroupText className="text-xs">Enter to send, Shift Enter for a new line</InputGroupText>
                {busy ? (
                  <InputGroupButton type="button" size="icon-sm" variant="outline" className="ml-auto" onClick={() => void stop()}>
                    <SquareIcon />
                    <span className="sr-only">Stop</span>
                  </InputGroupButton>
                ) : (
                  <InputGroupButton type="submit" size="icon-sm" variant="default" className="ml-auto" disabled={input.trim().length === 0}>
                    <ArrowUpIcon />
                    <span className="sr-only">Send</span>
                  </InputGroupButton>
                )}
              </InputGroupAddon>
            </InputGroup>
          </form>
        </div>
      </div>
    </MessageScrollerProvider>
  );
}
