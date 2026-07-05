"use client";


import { AppSidebar } from "@/components/app-sidebar";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@/components/ai-elements/prompt-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { useChat } from "@ai-sdk/react";
import { Bot, Loader2, RotateCcw, Sparkles, WandSparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { UIMessage } from "ai";
import type { Workspace } from "@/backend/types";

function getMessageText(parts: Array<{ type: string; text?: string }>) {
  return parts
    .filter((part) => part.type === "text")
    .map((part) => part.text ?? "")
    .join("\n");
}

function toAssistantActivityParts(message: UIMessage): Array<{ label: string; payload: string; type: "reasoning" | "tool" }> {
  const activities: Array<{ label: string; payload: string; type: "reasoning" | "tool" }> = [];

  for (const part of message.parts as Array<Record<string, unknown>>) {
    if (!part || typeof part !== "object" || typeof part.type !== "string") {
      continue;
    }

    if (part.type === "step-start") {
      continue;
    }

    if (part.type === "reasoning") {
      const text = typeof part.text === "string" ? part.text : "";
      if (text) {
        activities.push({ label: "Reasoning", payload: text, type: "reasoning" });
      }
      continue;
    }

    if (part.type.startsWith("tool-")) {
      const toolName = part.type.slice("tool-".length);
      const state = typeof part.state === "string" ? part.state : "unknown";

      let displayPayload = "";
      if (typeof part.input === "object") {
        displayPayload += `Input: ${JSON.stringify(part.input, null, 2)}\n`;
      }
      if (state === "result" && typeof part.output === "object") {
        displayPayload += `Output: ${JSON.stringify(part.output, null, 2)}`;
      } else if (state === "error") {
        displayPayload += `Error: ${part.errorText}`;
      } else {
        displayPayload += `Status: ${state}`;
      }

      activities.push({
        label: "Tool: " + toolName.replace(/_/g, " "),
        payload: displayPayload,
        type: "tool"
      });
    }
  }

  return activities;
}

export function ChatShell() {
  const [mounted, setMounted] = useState(false);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>("");

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [newWsName, setNewWsName] = useState("");
  const [newWsUrl, setNewWsUrl] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const handleCreateWorkspace = async (name: string, url: string) => {
    if (!url) return;
    setIsCreating(true);
    try {
      const res = await fetch("/api/workspace/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), repoUrl: url.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Failed to create workspace" }));
        console.error("Workspace create error:", err.error);
        return;
      }
      const data = await res.json();
      if (data.id) {
        setWorkspaces([data, ...workspaces]);
        setActiveWorkspaceId(data.id);
        localStorage.setItem("last_active_workspace", data.id);
        setNewWsName("");
        setNewWsUrl("");
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsCreating(false);
    }
  };

  const fetchWorkspaces = async () => {
    try {
      const res = await fetch("/api/workspaces");
      const data = await res.json();
      if (Array.isArray(data)) {
        setWorkspaces(data);
      }
    } catch (e) {
      console.error("Failed to fetch workspaces", e);
    }
  };

  useEffect(() => {
    setMounted(true);
    fetchWorkspaces();
    if (typeof window !== "undefined") {
      setActiveWorkspaceId(localStorage.getItem("last_active_workspace") || "");
    }
  }, []);

  useEffect(() => {
    const hasIndexingWorkspace = workspaces.some((ws) => ws.status === "indexing");
    if (!hasIndexingWorkspace) return;

    const interval = setInterval(() => {
      fetchWorkspaces();
    }, 5000);

    return () => clearInterval(interval);
  }, [workspaces]);

  // Auto-select first workspace if activeWorkspaceId is empty or doesn't exist anymore
  useEffect(() => {
    if (workspaces.length > 0) {
      const exists = workspaces.some((ws) => ws.id === activeWorkspaceId);
      if (!activeWorkspaceId || !exists) {
        const firstId = workspaces[0].id;
        setActiveWorkspaceId(firstId);
        localStorage.setItem("last_active_workspace", firstId);
      }
    }
  }, [workspaces, activeWorkspaceId]);

  const { messages, sendMessage, status, stop, setMessages } = useChat({
    id: activeWorkspaceId || "no-workspace",
    // @ts-expect-error - body is supported at runtime by @ai-sdk/react but not exposed in UseChatOptions type
    body: {
      workspaceId: activeWorkspaceId,
    },
  });

  const canSubmit = status !== "submitted" && status !== "streaming";

  const handleWorkspaceSelect = (id: string) => {
    setActiveWorkspaceId(id);
    localStorage.setItem("last_active_workspace", id);
  };

  const greeting = useMemo(
    () =>
      activeWorkspaceId
        ? "Ask anything about this repository."
        : "Create or select a workspace to get started.",
    [activeWorkspaceId]
  );

  return (
    <SidebarProvider defaultOpen>
      <AppSidebar
        activeWorkspaceId={activeWorkspaceId}
        onSelectWorkspace={handleWorkspaceSelect}
        workspaces={workspaces}
        setWorkspaces={setWorkspaces}
      />

      <SidebarInset className="bg-background">
        <div className="flex h-svh flex-col">
          <header className="sticky top-0 z-10 flex items-center justify-between border-b border-border/60 bg-background/90 px-3 py-2 backdrop-blur">
            <div className="flex items-center gap-2">
              <SidebarTrigger />
              <div className="text-sm text-muted-foreground">AskRepo Chat</div>
            </div>
            <Button
              onClick={() => setMessages([])}
              size="sm"
              type="button"
              variant="ghost"
            >
              <RotateCcw className="size-4" />
              Clear
            </Button>
          </header>

          <Conversation className="min-h-0 flex-1">
            <ConversationContent className="mx-auto w-full max-w-4xl px-3 py-5 md:px-6">
              {!mounted ? (
                <ConversationEmptyState
                  description="Initializing workspace environment..."
                  icon={<Loader2 className="size-5 animate-spin text-muted-foreground" />}
                  title="Initializing AskRepo"
                />
              ) : messages.length === 0 ? (
                activeWorkspaceId ? (
                  <ConversationEmptyState
                    description={greeting}
                    icon={<Bot className="size-5" />}
                    title="Start a conversation"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center p-8 max-w-md mx-auto bg-card rounded-md border border-border text-center space-y-6 my-auto shadow-sm animate-in fade-in zoom-in-95 duration-200">
                    <div className="size-10 bg-primary/5 rounded-md border border-primary/10 flex items-center justify-center text-primary">
                      <Sparkles className="size-5" />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="text-lg font-semibold tracking-tight text-foreground">Link a Repository</h2>
                      <p className="text-xs text-muted-foreground leading-relaxed max-w-sm">
                        Create a workspace by connecting your repository. AskRepo will index and prepare the code chunks for full-pipeline queries.
                      </p>
                    </div>
                    
                    <div className="w-full space-y-4 text-left">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Workspace Name</label>
                        <Input 
                          placeholder="e.g. My Feature Branch" 
                          value={newWsName} 
                          onChange={e => setNewWsName(e.target.value)} 
                          className="bg-background border border-border focus:ring-1 focus:ring-ring focus:border-ring rounded-md h-9 text-xs"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">GitHub Repository URL</label>
                        <Input 
                          placeholder="https://github.com/owner/repo" 
                          value={newWsUrl} 
                          onChange={e => setNewWsUrl(e.target.value)} 
                          className="bg-background border border-border focus:ring-1 focus:ring-ring focus:border-ring rounded-md h-9 text-xs"
                        />
                      </div>
                      
                      <div className="pt-2">
                        <Button 
                          onClick={() => handleCreateWorkspace(newWsName, newWsUrl)}
                          disabled={isCreating || !newWsUrl}
                          className="w-full bg-primary text-primary-foreground hover:bg-primary/95 transition-all text-xs font-semibold h-9 rounded-md shadow-xs cursor-pointer flex items-center justify-center"
                        >
                          {isCreating ? (
                            <>
                              <Loader2 className="animate-spin mr-2 size-3.5" />
                              Creating Index...
                            </>
                          ) : (
                            <>
                              <WandSparkles className="mr-2 size-3.5" />
                              Link Repository
                            </>
                          )}
                        </Button>
                      </div>

                      <div className="flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground/80 pt-1.5 border-t border-border/40">
                        <span>Press</span>
                        <kbd className="px-1.5 py-0.5 rounded border bg-muted font-mono text-[9px] font-bold">⌘</kbd>
                        <span>+</span>
                        <kbd className="px-1.5 py-0.5 rounded border bg-muted font-mono text-[9px] font-bold">N</kbd>
                        <span>to open anytime</span>
                      </div>
                    </div>
                  </div>
                )
              ) : null}

              {messages.map((message) => {
                const content = getMessageText(message.parts as Array<{ type: string; text?: string }>);
                const activities = toAssistantActivityParts(message);

                return (
                  <Message from={message.role} key={message.id}>
                    <MessageContent>
                      {message.role === "assistant" ? (
                        <div className="space-y-2">
                          {content ? <MessageResponse>{content}</MessageResponse> : null}
                          {activities.length > 0 && (
                            <div className="mt-4 border border-border bg-[#0b0b0c] dark:bg-[#080809] rounded-md overflow-hidden font-mono text-[11px] text-muted-foreground shadow-xs">
                              <div className="flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-muted/40 text-[10px] font-bold text-muted-foreground/85 tracking-wider uppercase">
                                <span className="size-2 rounded-full bg-primary/20 border border-primary/45 animate-pulse" />
                                <span>Pipeline Trace Console</span>
                                <span className="ml-auto text-[9px] text-muted-foreground/50">v4.4.6</span>
                              </div>
                              <div className="p-3 space-y-2.5 max-h-[300px] overflow-y-auto">
                                {activities.map((activity, idx) => (
                                  <div className="space-y-1" key={`${activity.label}-${idx}`}>
                                    <div className="flex items-center gap-2 text-foreground font-semibold">
                                      <span className="text-primary font-bold">{`>`}</span>
                                      <span>{activity.label}</span>
                                      <span className={`ml-auto text-[9px] px-1.5 py-0.2 rounded-sm border uppercase font-bold tracking-wider ${
                                        activity.type === "reasoning" 
                                          ? "border-blue-500/25 bg-blue-500/5 text-blue-400" 
                                          : "border-primary/25 bg-primary/5 text-primary"
                                      }`}>
                                        {activity.type === "reasoning" ? "Reasoning" : "Execution"}
                                      </span>
                                    </div>
                                    <pre className="pl-3 py-1.5 border-l border-border/60 overflow-x-auto text-muted-foreground/90 leading-normal font-mono whitespace-pre-wrap">
                                      {activity.payload}
                                    </pre>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap">{content}</p>
                      )}
                    </MessageContent>
                  </Message>
                );
              })}
              {status === "streaming" && messages[messages.length - 1]?.role !== "assistant" && (
                <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground animate-pulse">
                  <Bot className="size-3" />
                  <span>Thinking...</span>
                </div>
              )}
            </ConversationContent>
            <ConversationScrollButton />
          </Conversation>

          <div className="border-t border-border/60 bg-background px-3 py-3 md:px-6">
            <div className="mx-auto w-full max-w-4xl">
              <PromptInput
                onSubmit={async ({ text }) => {
                  const clean = text.trim();
                  if (!clean || !canSubmit) return;
                  if (!activeWorkspaceId) {
                    // Logic to prompt user to select/create a workspace
                    return;
                  }
                  await sendMessage({ text: clean }, {
                    body: {
                      workspaceId: activeWorkspaceId,
                    }
                  });
                }}
              >
                <PromptInputBody>
                  <PromptInputTextarea placeholder={activeWorkspaceId ? "Ask anything about your codebase..." : "Select a workspace to start chatting..."} />
                </PromptInputBody>
                <PromptInputFooter>
                  <PromptInputTools>
                    <Button size="sm" type="button" variant="ghost">
                      <WandSparkles className="size-4" />
                      Reason
                    </Button>
                  </PromptInputTools>
                  <PromptInputSubmit
                    disabled={!canSubmit}
                    onStop={stop}
                    status={status}
                  />
                </PromptInputFooter>
              </PromptInput>
            </div>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
