# AskRepo

An AI-powered GitHub repository analysis and chat assistant. Point it at any GitHub repo and ask questions about the codebase — find bugs, understand architecture, analyze commits, and get actionable TODOs.

Built with **Gemini 2.5 Flash**, **Upstash Vector/Redis**, and **Trigger.dev** for background processing.

## Features

- **Conversational repo analysis** — Chat with an AI that has deep context about your codebase via a multi-agent pipeline
- **Grep-first, vector-fallback search** — Fast keyword search with semantic vector fallback when grep results are sparse
- **Multi-agent pipeline** — Planner → Search → Context Builder → Analyzer → Formatter chain with heuristic fallbacks
- **Workspace management** — Create workspaces linked to GitHub repos, with automatic indexing
- **Commit risk analysis** — Analyze individual commits for risk level and impact summary
- **Import expansion** — Context builder resolves relative imports to pull in dependency files
- **Incremental re-indexing** — Only re-embeds changed files when the repo updates
- **PWA support** — Installable as a progressive web app

## Tech Stack

| Layer | Technology |
|---|---|
| **Monorepo** | Turborepo + Bun workspaces |
| **Frontend** | Next.js 16, React 19, TailwindCSS 4, shadcn/ui |
| **AI/Chat** | Vercel AI SDK, Gemini 2.5 Flash |
| **Embeddings** | Gemini Embedding 2 (1536-dim) |
| **Vector DB** | Upstash Vector |
| **KV Store** | Upstash Redis |
| **Background Jobs** | Trigger.dev v4 |
| **VCS** | GitHub REST API |

## Architecture

```
User Chat → Gemini 2.5 Flash (with 6 tools)
                ├── planner        → intent + keyword extraction
                ├── search         → grep + vector search
                ├── context_builder → file fetching + import expansion
                ├── analyzer       → issue/TODO generation
                ├── full_analyze   → complete pipeline
                └── commit_analysis → commit diff risk analysis

Background Jobs (Trigger.dev)
                ├── repo_ingest      → full repo indexing into vector DB
                └── commit_analysis  → commit risk analysis
```

## Getting Started

### Prerequisites

- [Bun](https://bun.sh/) (v1.3.5+)
- [Node.js](https://nodejs.org/) (v18+)

### 1. Clone and install

```bash
git clone https://github.com/<your-username>/AskRepo.git
cd AskRepo
bun install
```

### 2. Configure environment variables

Copy the example env file and fill in your credentials:

```bash
cp .env.example apps/web/.env.local
```

You'll need:

| Variable | Source |
|---|---|
| `GEMINI_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) |
| `GITHUB_TOKEN` | [GitHub Settings → Tokens](https://github.com/settings/tokens) |
| `UPSTASH_REDIS_REST_URL` | [Upstash Console](https://console.upstash.com/) |
| `UPSTASH_REDIS_REST_TOKEN` | [Upstash Console](https://console.upstash.com/) |
| `UPSTASH_VECTOR_REST_URL` | [Upstash Console](https://console.upstash.com/) |
| `UPSTASH_VECTOR_REST_TOKEN` | [Upstash Console](https://console.upstash.com/) |
| `TRIGGER_SECRET_KEY` | [Trigger.dev Dashboard](https://cloud.trigger.dev/) |

### 3. Run the dev server

```bash
bun run dev
```

The app will be available at [http://localhost:3000](http://localhost:3000).

### 4. (Optional) Run Trigger.dev for background jobs

```bash
npx trigger.dev@latest dev
```

This enables async repo indexing and commit analysis tasks.

## Project Structure

```
AskRepo/
├── apps/web/                      # Next.js 16 app
│   ├── app/                       # Pages and API routes
│   │   ├── page.tsx               # Main chat interface
│   │   ├── analyze/               # Standalone analysis form
│   │   └── api/
│   │       ├── chat/              # Streaming chat (Gemini + tools)
│   │       ├── analyze/           # Full pipeline endpoint
│   │       ├── workspace/         # Workspace CRUD
│   │       ├── workspaces/        # List workspaces
│   │       └── chats/             # Chat thread management
│   ├── backend/
│   │   ├── agents/                # AI agent implementations
│   │   ├── jobs/                  # Background job logic
│   │   ├── services/              # Core services (GitHub, embeddings, Redis, etc.)
│   │   └── types.ts               # Shared types and parsers
│   └── components/                # React components (chat UI, sidebar, shadcn)
├── trigger/                       # Trigger.dev task definitions
├── packages/                      # Shared monorepo packages
│   ├── ui/                        # Shared component library
│   ├── eslint-config/             # ESLint configuration
│   └── typescript-config/         # TypeScript configuration
├── trigger.config.ts              # Trigger.dev configuration
└── turbo.json                     # Turborepo configuration
```

## How It Works

1. **Create a workspace** — Link a GitHub repository. AskRepo indexes the codebase into Upstash Vector via a Trigger.dev background task.

2. **Ask questions** — The chat interface sends your message to Gemini 2.5 Flash, which autonomously decides which tools to use:
   - Extracts intent and keywords (planner)
   - Searches the repo via grep + vector search
   - Builds bounded context with import expansion
   - Generates structured issues and TODOs

3. **Get answers** — The AI responds with code-grounded analysis, citing specific files and providing actionable recommendations.

## License

MIT
