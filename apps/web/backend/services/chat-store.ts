import { getRedis, isRedisConfigured } from "./redis";
import type { UIMessage } from "ai";

export type ChatThread = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  lastUserMessage: string;
};

const THREAD_INDEX_KEY = "chat:threads";



function threadKey(id: string): string {
  return "chat:thread:" + id;
}

function messagesKey(id: string): string {
  return "chat:messages:" + id;
}

function extractText(message: UIMessage): string {
  return message.parts
    .map((part) => {
      if (part.type !== "text") {
        return "";
      }
      return part.text ?? "";
    })
    .filter((text) => text.length > 0)
    .join(" ")
    .trim();
}

function deriveTitle(messages: UIMessage[]): string {
  const userMessage = messages.find((message) => message.role === "user");
  const text = userMessage ? extractText(userMessage) : "";
  if (!text) {
    return "New Chat";
  }
  return text.length > 56 ? text.slice(0, 56) + "..." : text;
}

function parseThread(value: unknown): ChatThread | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.id !== "string" ||
    typeof raw.title !== "string" ||
    typeof raw.createdAt !== "number" ||
    typeof raw.updatedAt !== "number" ||
    typeof raw.lastUserMessage !== "string"
  ) {
    return null;
  }
  return {
    id: raw.id,
    title: raw.title,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    lastUserMessage: raw.lastUserMessage,
  };
}

function parseMessages(value: unknown): UIMessage[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value as UIMessage[];
}

export function isChatStoreConfigured(): boolean {
  return isRedisConfigured();
}

export async function listChatThreads(limit = 30): Promise<ChatThread[]> {
  if (!isRedisConfigured()) {
    return [];
  }
  const redis = getRedis();

  const ids = await redis.zrange<string[]>(THREAD_INDEX_KEY, 0, Math.max(0, limit - 1), {
    rev: true,
  });

  const rawThreads = await Promise.all(
    ids.map((id) => redis.get<unknown>(threadKey(id)))
  );

  const threads: ChatThread[] = [];
  for (const raw of rawThreads) {
    const thread = parseThread(raw);
    if (thread) {
      threads.push(thread);
    }
  }
  return threads;
}

export async function getChatById(id: string): Promise<{ thread: ChatThread | null; messages: UIMessage[] }> {
  if (!isRedisConfigured()) {
    return { thread: null, messages: [] };
  }
  const redis = getRedis();

  const [threadRaw, messagesRaw] = await Promise.all([
    redis.get<unknown>(threadKey(id)),
    redis.get<unknown>(messagesKey(id)),
  ]);

  return {
    thread: parseThread(threadRaw),
    messages: parseMessages(messagesRaw),
  };
}

export async function saveChatConversation(id: string, messages: UIMessage[]): Promise<void> {
  if (!isRedisConfigured()) {
    return;
  }
  const redis = getRedis();

  const now = Date.now();
  const existing = parseThread(await redis.get<unknown>(threadKey(id)));
  const lastUser = [...messages]
    .reverse()
    .find((message) => message.role === "user");
  const lastUserMessage = lastUser ? extractText(lastUser) : existing?.lastUserMessage ?? "";

  const thread: ChatThread = {
    id,
    title: existing?.title && existing.title !== "New Chat" ? existing.title : deriveTitle(messages),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    lastUserMessage,
  };

  await Promise.all([
    redis.set(threadKey(id), thread),
    redis.set(messagesKey(id), messages),
    redis.zadd(THREAD_INDEX_KEY, {
      score: now,
      member: id,
    }),
  ]);
}
