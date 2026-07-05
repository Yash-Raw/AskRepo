import { NextResponse } from "next/server";

import { runFullPipeline } from "@/backend/services/pipeline";
import { parseAnalyzeRequest } from "@/backend/types";

export const maxDuration = 30;
export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const input = parseAnalyzeRequest(body);

    let repoUrl = input.repo;
    let branch = input.branch;

    if (input.workspaceId) {
      const { getWorkspace } = await import("@/backend/services/workspace-service");
      const workspace = await getWorkspace(input.workspaceId);
      if (!workspace) {
        throw new Error("Workspace not found");
      }
      if (workspace.status !== "ready") {
        return NextResponse.json(
          { error: "Workspace is still indexing. Please wait." },
          { status: 202 }
        );
      }
      repoUrl = workspace.repoUrl;
      branch = undefined; // workspace already resolved
    }

    const result = await runFullPipeline({
      repo: repoUrl,
      query: input.query,
      branch,
      contextLimit: input.contextLimit,
      searchLimit: input.searchLimit,
    });

    return NextResponse.json({
      repo: result.repoId,
      version: result.version,
      planner: result.planner,
      search: result.search,
      context: result.context,
      analysis: result.analysis,
      formatted: result.formatted,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown analysis error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
