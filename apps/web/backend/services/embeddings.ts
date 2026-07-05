import { google } from "@ai-sdk/google";
import { embedMany } from "ai";
import { SearchHit } from "../types";

export type CodeChunk = {
  id: string;
  repoId: string;
  version: string;
  filePath: string;
  content: string;
  embedding: number[];
};

export type EmbeddingQuery = {
  repoId: string;
  version: string;
  query: string;
  topK?: number;
};

const GEMINI_EMBEDDINGS_MODEL = "gemini-embedding-2";

function upstashBaseUrl(): string | null {
  return process.env.UPSTASH_VECTOR_REST_URL ?? null;
}

function upstashToken(): string | null {
  return process.env.UPSTASH_VECTOR_REST_TOKEN ?? null;
}

function geminiKey(): string | null {
  return process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? null;
}

function ensureVersion(version: string): void {
  if (version.trim().length < 7) {
    throw new Error("Invalid repo version. Expected a commit SHA-like value.");
  }
}

function buildVersionFilter(repoId: string, version: string): string {
  return 'repoId = "' + repoId + '" AND version = "' + version + '"';
}

export function versionNamespace(repoId: string, version: string): string {
  ensureVersion(version);
  return repoId + ":" + version;
}

export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  const key = geminiKey();
  if (!key || texts.length === 0) {
    return [];
  }

  let attempts = 0;
  const maxAttempts = 5;
  const initialDelay = 2000; // start with 2s delay

  while (attempts < maxAttempts) {
    try {
      const { embeddings } = await embedMany({
        model: google.textEmbeddingModel(GEMINI_EMBEDDINGS_MODEL),
        values: texts,
      });

      // Truncate to 1536 to perfectly match Upstash Vector DB dimension
      return embeddings.map((emb) => emb.slice(0, 1536));
    } catch (err: unknown) {
      attempts++;
      
      const errString = String(err);
      const isRateLimit = 
        errString.includes("429") || 
        errString.includes("quota") || 
        errString.includes("RESOURCE_EXHAUSTED") ||
        (err !== null &&
          typeof err === "object" &&
          (("statusCode" in err && err.statusCode === 429) ||
            ("status" in err && err.status === 429)));
      
      if (isRateLimit && attempts < maxAttempts) {
        // Parse retry delay if available in the error message (e.g. "Please retry in 37s")
        let waitTime = initialDelay * Math.pow(2, attempts); // Exponential backoff fallback
        const match = errString.match(/retry in ([\d.]+)\s*s/i);
        if (match && match[1]) {
          waitTime = (parseFloat(match[1]) + 2) * 1000; // Wait slightly longer than the requested retry period
        }
        
        console.warn(
          `[Gemini Rate Limit] generateEmbeddings limit hit (attempt ${attempts}/${maxAttempts}). Retrying in ${Math.round(
            waitTime / 1000
          )} seconds...`
        );
        await new Promise((resolve) => setTimeout(resolve, waitTime));
      } else {
        throw err;
      }
    }
  }

  throw new Error("Failed to generate embeddings after maximum retry attempts");
}

export async function upsertCodeChunks(chunks: CodeChunk[]): Promise<void> {
  const baseUrl = upstashBaseUrl();
  const token = upstashToken();
  if (!baseUrl || !token || chunks.length === 0) {
    return;
  }

  const payload = chunks.map((chunk) => ({
    id: chunk.id,
    vector: chunk.embedding,
    metadata: {
      repoId: chunk.repoId,
      version: chunk.version,
      filePath: chunk.filePath,
      content: chunk.content,
    },
  }));

  const res = await fetch(baseUrl + "/upsert", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error("Upstash upsert failed: " + res.status + " " + body.slice(0, 240));
  }
}

export async function deleteEmbeddingsForVersion(params: {
  repoId: string;
  version: string;
}): Promise<void> {
  const baseUrl = upstashBaseUrl();
  const token = upstashToken();
  if (!baseUrl || !token) {
    return;
  }

  ensureVersion(params.version);

  const res = await fetch(baseUrl + "/delete", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      filter: buildVersionFilter(params.repoId, params.version),
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error("Upstash delete failed: " + res.status + " " + body.slice(0, 240));
  }
}

export async function queryVersionedVectors(params: EmbeddingQuery): Promise<SearchHit[]> {
  const baseUrl = upstashBaseUrl();
  const token = upstashToken();
  ensureVersion(params.version);

  if (!baseUrl || !token || params.query.trim().length === 0) {
    return [];
  }

  const embeddings = await generateEmbeddings([params.query]);
  const queryEmbedding = embeddings[0];
  if (!queryEmbedding) {
    return [];
  }

  const res = await fetch(baseUrl + "/query", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      vector: queryEmbedding,
      topK: params.topK ?? 8,
      includeMetadata: true,
      filter: buildVersionFilter(params.repoId, params.version),
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error("Upstash query failed: " + res.status + " " + body.slice(0, 240));
  }

  const data = (await res.json()) as {
    result?: Array<{
      score?: number;
      metadata?: { filePath?: string; content?: string; version?: string; repoId?: string };
    }>;
  };

  const hits: SearchHit[] = [];
  for (const item of data.result ?? []) {
    const filePath = item.metadata?.filePath;
    const content = item.metadata?.content;
    const hitVersion = item.metadata?.version;
    const hitRepoId = item.metadata?.repoId;
    if (!filePath || !content || hitVersion !== params.version || hitRepoId !== params.repoId) {
      continue;
    }

    hits.push({
      path: filePath,
      snippet: content.slice(0, 280),
      score: item.score ?? 0,
      source: "vector",
    });
  }

  return hits;
}

export async function upsertRelevantContextVectors(params: {
  repoId: string;
  version: string;
  files: Array<{ path: string; content: string }>;
}): Promise<void> {
  ensureVersion(params.version);
  if (params.files.length === 0) {
    return;
  }

  const chunks: Array<{ id: string; filePath: string; text: string }> = [];

  for (const file of params.files) {
    const lines = file.content.split("\n");
    const blockSize = 90;
    for (let i = 0; i < lines.length; i += blockSize) {
      const text = lines
        .slice(i, i + blockSize)
        .join("\n")
        .trim()
        .slice(0, 3000);
      if (!text) {
        continue;
      }
      const rawId =
        params.repoId + ":" + params.version + ":" + file.path + ":" + String(i + 1);
      const id = rawId.replace(/[^a-zA-Z0-9:_-]/g, "_").slice(0, 220);
      chunks.push({
        id,
        filePath: file.path,
        text,
      });
    }
  }

  if (chunks.length === 0) {
    return;
  }

  const vectors = await generateEmbeddings(chunks.map((chunk) => chunk.text));
  if (vectors.length === 0) {
    return;
  }

  const payload: CodeChunk[] = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const vector = vectors[i];
    if (!vector) {
      continue;
    }
    const chunk = chunks[i];
    payload.push({
      id: chunk.id,
      repoId: params.repoId,
      version: params.version,
      filePath: chunk.filePath,
      content: chunk.text,
      embedding: vector,
    });
  }

  await upsertCodeChunks(payload);
}
