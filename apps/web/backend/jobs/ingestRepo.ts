import { CodeChunk, generateEmbeddings, upsertCodeChunks } from "../services/embeddings";
import { limitConcurrency } from "../services/concurrency";
import {
  getChangedFilesBetween,
  getFileContent,
  getLatestCommitSha,
  listRepositoryFiles,
  parseRepoRef,
} from "../services/github";
import { shouldIndexPath } from "../services/repo";
import { updateWorkspace } from "../services/workspace-service";

type IngestInput = {
  repo: string;
  workspaceId: string;
  branch?: string;
  previousVersion?: string;
};

function chunkContent(filePath: string, content: string): Array<{ idSuffix: string; text: string }> {
  const chunks: Array<{ idSuffix: string; text: string }> = [];
  const lines = content.split("\n");
  const blockSize = 80;
  let i = 0;
  while (i < lines.length) {
    const block = lines.slice(i, i + blockSize).join("\n").trim();
    if (block.length > 0) {
      chunks.push({
        idSuffix: filePath + ":" + String(i + 1),
        text: block.slice(0, 3000),
      });
    }
    i += blockSize;
  }
  return chunks;
}

async function stableChunkId(repoId: string, version: string, suffix: string): Promise<string> {
  const msg = repoId + ":" + version + ":" + suffix;
  const data = new TextEncoder().encode(msg);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}



export async function ingestRepository(input: IngestInput): Promise<{
  repoId: string;
  version: string;
  processedFiles: number;
  chunkCount: number;
}> {
  const repoRef = parseRepoRef(input.repo, input.branch);
  const repoId = repoRef.owner + "/" + repoRef.repo;
  const version = await getLatestCommitSha(repoRef);

  try {
    const changedFiles =
      input.previousVersion && input.previousVersion !== version
        ? await getChangedFilesBetween(repoRef, input.previousVersion, version)
        : null;

    const candidatePaths =
      changedFiles && changedFiles.length > 0
        ? changedFiles
        : (await listRepositoryFiles(repoRef, version)).map((item) => item.path);

    const indexable = candidatePaths.filter((p) => shouldIndexPath(p)).slice(0, 400);

    // Fetch file contents in parallel (polite concurrency = 15)
    const fileContents = await limitConcurrency(
      indexable,
      15,
      async (path) => {
        const content = await getFileContent(repoRef, path, version);
        return { path, content };
      }
    );

    const allChunkTasks: Array<{
      filePath: string;
      idSuffix: string;
      text: string;
    }> = [];

    for (const file of fileContents) {
      if (!file.content) {
        continue;
      }
      const fileChunks = chunkContent(file.path, file.content);
      for (const fc of fileChunks) {
        allChunkTasks.push({
          filePath: file.path,
          idSuffix: fc.idSuffix,
          text: fc.text,
        });
      }
    }

    // Generate embeddings in smaller batches to stay well within Gemini API Free Tier quotas/limits
    const batchSize = 25;
    const allVectors: number[][] = [];
    for (let i = 0; i < allChunkTasks.length; i += batchSize) {
      if (i > 0) {
        // Add a 1.5-second delay between batches to spread API requests nicely
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      const batch = allChunkTasks.slice(i, i + batchSize);
      const vectors = await generateEmbeddings(batch.map((c) => c.text));
      allVectors.push(...vectors);
    }

    // Compute all chunk IDs in parallel — avoids sequential await per chunk
    const chunkIds = await Promise.all(
      allChunkTasks.map((task) => stableChunkId(repoId, version, task.idSuffix))
    );

    const chunks: CodeChunk[] = [];
    for (let i = 0; i < allChunkTasks.length; i++) {
      const vector = allVectors[i];
      if (!vector) {
        continue;
      }
      const task = allChunkTasks[i];
      chunks.push({
        id: chunkIds[i],
        repoId,
        version,
        filePath: task.filePath,
        content: task.text,
        embedding: vector,
      });
    }

    // Upsert chunks in batches of 500 to keep Upstash Vector DB requests clean
    if (chunks.length > 0) {
      const upsertBatchSize = 500;
      for (let i = 0; i < chunks.length; i += upsertBatchSize) {
        const batch = chunks.slice(i, i + upsertBatchSize);
        await upsertCodeChunks(batch);
      }
    }

    // Update workspace status
    await updateWorkspace(input.workspaceId, {
      status: "ready",
      currentVersion: version,
    });

    return {
      repoId,
      version,
      processedFiles: indexable.length,
      chunkCount: chunks.length,
    };
  } catch (error) {
    console.error("Ingestion failed", error);
    await updateWorkspace(input.workspaceId, {
      status: "error",
    });
    throw error;
  }
}
