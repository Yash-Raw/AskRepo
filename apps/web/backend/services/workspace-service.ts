import { getRedis } from "./redis";
import { tasks } from "@trigger.dev/sdk/v3";
import { parseRepoRef } from "./github";
import { Workspace } from "../types";
import { deleteEmbeddingsForVersion } from "./embeddings";

const WORKSPACE_INDEX_KEY = "workspace:ids";
const WORKSPACE_KEY_PREFIX = "workspace:detail:";

export async function createWorkspace(name: string, repoUrl: string): Promise<Workspace> {
  const redis = getRedis();
  const repoRef = parseRepoRef(repoUrl);
  const repoId = `${repoRef.owner}/${repoRef.repo}`;
  const workspaceId = crypto.randomUUID();
  const now = Date.now();

  const workspace: Workspace = {
    id: workspaceId,
    name: name.trim() || repoId,
    repoUrl: repoUrl.trim(),
    repoId,
    currentVersion: "pending",
    status: "indexing",
    createdAt: now,
  };

  // 1. Save to Redis
  await redis.set(`${WORKSPACE_KEY_PREFIX}${workspaceId}`, workspace);
  await redis.zadd(WORKSPACE_INDEX_KEY, { score: now, member: workspaceId });

  // 2. Trigger async ingest via name to avoid Edge runtime SDK import issues
  // We use the string "repo_ingest" to avoid importing the task definition (and its heavy deps) into Edge
  // Wrap with a timeout and try/catch so network/API issues with Trigger.dev never block the workspace creation response in the UI.
  try {
    const triggerPromise = tasks.trigger("repo_ingest", {
      repo: repoUrl,
      workspaceId: workspaceId,
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Trigger.dev queue timeout after 3 seconds")), 3000)
    );

    await Promise.race([triggerPromise, timeoutPromise]);
  } catch (err) {
    console.error("Warning: Failed to trigger background ingestion task:", err);
  }

  return workspace;
}

export async function getWorkspace(id: string): Promise<Workspace | null> {
  const redis = getRedis();
  const data = await redis.get<Workspace>(`${WORKSPACE_KEY_PREFIX}${id}`);
  return data || null;
}

export async function listWorkspaces(): Promise<Workspace[]> {
  const redis = getRedis();
  const ids = await redis.zrange<string[]>(WORKSPACE_INDEX_KEY, 0, -1, { rev: true });
  
  const workspaces = await Promise.all(
    ids.map((id) => getWorkspace(id))
  );
  return workspaces.filter((ws): ws is Workspace => ws !== null);
}

export async function updateWorkspace(id: string, updates: Partial<Workspace>): Promise<void> {
  const redis = getRedis();
  const existing = await getWorkspace(id);
  if (!existing) return;

  const updated = { ...existing, ...updates };
  await redis.set(`${WORKSPACE_KEY_PREFIX}${id}`, updated);
}

export async function deleteWorkspace(id: string): Promise<boolean> {
  const redis = getRedis();
  const workspace = await getWorkspace(id);
  if (!workspace) return false;

  // 1. Delete details from Redis
  await redis.del(`${WORKSPACE_KEY_PREFIX}${id}`);
  await redis.zrem(WORKSPACE_INDEX_KEY, id);

  // 2. Try to clean up embeddings from Upstash Vector DB (best effort)
  if (workspace.repoId && workspace.currentVersion && workspace.currentVersion !== "pending") {
    try {
      await deleteEmbeddingsForVersion({
        repoId: workspace.repoId,
        version: workspace.currentVersion,
      });
    } catch (err) {
      console.error(`Failed to clean up embeddings for workspace ${id}:`, err);
    }
  }

  return true;
}
