import { runAnalyzerAgent } from "@/backend/agents/analyzer";
import { runContextBuilder } from "@/backend/agents/context";
import { formatAgentResponse, type FormattedResponse } from "@/backend/agents/formatter";
import { runPlannerAgent } from "@/backend/agents/planner";
import { runSearchAgent } from "@/backend/agents/search";
import { upsertRelevantContextVectors } from "@/backend/services/embeddings";
import { getLatestCommitSha, parseRepoRef } from "@/backend/services/github";
import type {
  AnalyzerOutput,
  ContextOutput,
  PlannerOutput,
  RepoRef,
  SearchOutput,
} from "@/backend/types";

export type PipelineInput = {
  repo: string;
  query: string;
  branch?: string;
  contextLimit?: number;
  searchLimit?: number;
};

export type PipelineResult = {
  repoId: string;
  version: string;
  repoRef: RepoRef;
  planner: PlannerOutput;
  search: SearchOutput;
  context: ContextOutput;
  analysis: AnalyzerOutput;
  formatted: FormattedResponse;
};

/**
 * Run the full analysis pipeline: planner → search → context → analyzer → format.
 * Parallelizes independent steps (planner + commit SHA fetch) for lower latency.
 * Optionally upserts context vectors for future semantic search.
 */
export async function runFullPipeline(input: PipelineInput): Promise<PipelineResult> {
  const repoRef = parseRepoRef(input.repo, input.branch);
  const repoId = repoRef.owner + "/" + repoRef.repo;

  // Run planner and commit fetch in parallel — they are independent
  const [planner, version] = await Promise.all([
    runPlannerAgent(input.query),
    getLatestCommitSha(repoRef),
  ]);

  const search = await runSearchAgent({
    repo: repoRef,
    repoVersion: version,
    repoId,
    plan: planner,
    query: input.query,
    limit: input.searchLimit ?? 12,
  });

  const context = await runContextBuilder({
    repo: repoRef,
    repoVersion: version,
    search,
    limit: input.contextLimit ?? 8,
  });

  const analysis = await runAnalyzerAgent({
    query: input.query,
    context,
  });

  // Fire-and-forget: upsert context into vector store for future queries
  upsertRelevantContextVectors({
    repoId,
    version,
    files: context.relevantFiles.map((f) => ({ path: f.path, content: f.content })),
  }).catch(() => undefined);

  const formatted = formatAgentResponse({
    query: input.query,
    planner,
    search,
    context,
    analysis,
  });

  return { repoId, version, repoRef, planner, search, context, analysis, formatted };
}
