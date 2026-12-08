# Shared Workspace — implementation plan

## Scope and delivery stance

This brief turns the build directive into a real first release of the control plane, not a visual simulation. The first release will ship a responsive control center, database-backed projects and sessions, authenticated activity and approval records, a guarded terminal runner that can execute against an explicitly configured workspace root, live command output over Server-Sent Events, interruption, manual-control state, evidence records, and two clearly separate integration surfaces: a remote MCP-compatible JSON-RPC endpoint and an OpenAI API agent endpoint. The UI will never fabricate terminal output or claim that Android ChatGPT has a direct MCP connection.

The implementation uses the initialized Manus WebDev project with its managed server and MySQL database. No paid external compute or third-party infrastructure will be provisioned without explicit authorization. The OS-level runner is fail-closed when `WORKSPACE_ROOT` is absent; the production deployment therefore remains safe until a persistent workspace runner is attached. Browser automation, repository cloning, and cross-session OS persistence require a separately authorized runner/VM adapter and will be represented as blocked capabilities until that adapter is configured.

## Architecture

- **Web client:** React + Vite + Tailwind, rendered as a dense dark mission-control interface that remains usable at phone width. The main view contains the workspace header, status rail, project switcher, terminal, activity stream, approvals, and evidence panel.
- **API:** Express + tRPC for typed application operations, plus explicit REST endpoints for SSE terminal streaming and MCP JSON-RPC. Protected mutations use the starter Manus OAuth session and role-aware authorization.
- **Persistence:** Drizzle/MySQL tables for projects, workspace sessions, terminal commands, activity events, approval requests, and evidence. Every state-changing action records an append-only activity event with actor and timestamp.
- **Runner:** A server-side command adapter uses `WORKSPACE_ROOT` as the only allowed root and rejects path traversal, shell metacharacter use outside an explicit command policy, and destructive commands without an approval record. The child process is tracked in memory for live interruption while command output and terminal state are persisted.
- **Integration boundaries:** `/api/mcp` is a separate authenticated JSON-RPC surface with tools for status, project listing, command requests, approvals, and activity reads. `/api/agent/run` accepts an OpenAI-compatible agent request only when a server-side OpenAI credential and runner are explicitly configured; it does not imply that the ChatGPT Android application can attach directly.
- **Deployment:** WebDev runtime command `pnpm dev`, health endpoint `/api/health`, route manifest at `/manus-routes.json`, and container production entrypoint from the starter. No deployment visibility or auto-publish setting will be changed.

## Product design

### Design movement

1. **Terminal editorial** — 0.07 probability: monochrome typography, hard rules, and a document-like activity trail.
2. **Signal room** — 0.05 probability: dark graphite surfaces with electric status colors and compact instrument panels.
3. **Soft SaaS** — 0.03 probability: rounded cards, broad whitespace, and pastel workflow affordances.

**Chosen direction: Signal room.**

### Core principles

- Make system truth visible: every capability is labeled live, configured, waiting, or blocked.
- Prefer operational density over decorative chrome: controls, output, and approvals stay close to the work.
- Use permission as part of the interface: dangerous actions look different and cannot silently proceed.
- Treat mobile as a first-class observation surface: the terminal and activity stream collapse into readable, thumb-friendly panels.

### Color philosophy

Graphite-black surfaces establish a calm control-room baseline. Acid lime is the signature color for active/live state, amber marks human approval, and coral marks stop or failure. Cool slate typography carries supporting detail without competing with command output.

### Layout paradigm

A two-tier command layout: a narrow status rail on the left, a dominant terminal workbench in the center, and a right-side evidence/approval rail. At mobile widths the rail becomes an ordered stack beneath the terminal and a sticky bottom action strip exposes Stop, Approvals, and Connect.

### Signature elements

- A thin “signal line” above the main workbench showing runner, database, and integration state.
- Monospaced command/output blocks nested inside editorial sans-serif panels.
- Tiny uppercase state labels paired with luminous dots instead of generic badges.

### Interaction and motion

Actions acknowledge immediately with a state transition: queued → running → complete/stopped/failed. Live output uses a restrained pulse on the status dot, not a distracting spinner. Approval requests slide into the right rail and remain until explicitly approved or rejected. Mobile bottom controls stay static and high contrast.

### Typography system

Use `DM Sans` for interface text and `IBM Plex Mono` for commands, IDs, timestamps, and evidence. Headlines use compact weight 700; body copy stays at 13–15px with generous line height. All-caps labels use 10–11px tracking.

### Brand essence and voice

**Positioning:** a transparent command center for humans and agents sharing one development workspace. Personality: candid, precise, watchful.

- Headline: “Operate the workspace. Keep the human in the loop.”
- Microcopy: “Nothing runs here unless the workspace can prove where it runs.”

### Wordmark and signature color

The wordmark is `shared / workspace` with a slash-shaped cursor mark. Signature brand color: signal lime `#C7F36B`.

## Project structure

- `client/src/pages/Home.tsx`: main control center and responsive workspace interactions.
- `client/src/index.css`: signal-room theme, layout primitives, terminal styling, and mobile behavior.
- `client/src/App.tsx`: routes and providers.
- `server/routers.ts`: typed dashboard, project, command, approval, and evidence operations.
- `server/terminal.ts`: guarded workspace command execution and live event registry.
- `server/db.ts`: database queries and event persistence.
- `drizzle/schema.ts` and `drizzle/*.sql`: durable workspace data model.
- `server/_core/index.ts`: health, route manifest, tRPC, SSE terminal routes, MCP bridge, and agent bridge.
- `public/manus-routes.json`: complete page route manifest.

## Build workflow

1. Extend the schema and generate/apply a migration without changing the starter user contract.
2. Implement the guarded runner, SSE stream, REST bridges, and typed procedures.
3. Replace the example page with the responsive control center and connect it to the API.
4. Register TypeScript diagnostics, declare the managed `pnpm dev` runtime, and verify health, route manifest, typecheck, and production build.
5. Save the delivered implementation to the canonical project remote. Report exact operational capabilities and blockers rather than marking unexecuted acceptance clauses as passed.


## Connected voice/session slice (December 2026)

The first connected vertical slice reuses the existing guarded runner and persistence rather than introducing a parallel execution path. `server/terminal.ts` remains the source of truth for command lifecycle and publishes snapshot/output/status events through `/api/terminal/stream/:id`; `Home.tsx` subscribes with `EventSource`, renders live output/status, and narrates only observed lifecycle outcomes. Browser `speechSynthesis` is an output adapter with mute/pause/resume controls, while browser SpeechRecognition is an optional input adapter that writes into the same authenticated question flow as typed text. Questions POST to `/api/agent/run` with credentials included; provider credentials remain server-side.

Shared-session controls call the existing protected `workspace.createSession` mutation and use the existing OAuth boundary for sign-in, manual takeover, command requests, approvals, and interruption. The UI labels the current control state and keeps voice, terminal, approval, activity, and evidence surfaces visually distinct. CSS remains the signal-room stylesheet with appended responsive rules for the voice card, question field, narration log, and session action stack.

## Explicitly open platform adapters

This slice is not the universal capability claim. GitHub authorization/cloning and branch adapters, a durable runner/VM beyond the configured `WORKSPACE_ROOT`, browser/GUI computer-use, server-side speech output, heartbeat/reconnect/revocation, formal human↔AI handoff transitions, file/repository/build/test/deployment event producers, and authenticated Android acceptance tests remain open. These are tracked as blocked or waiting in the UI and must acquire real authorization and execution evidence before being marked complete.

## Durable human-in-the-loop control and secure runtime validation (December 2026)

The control plane now treats the persisted `workspace_sessions.status` as an authorization boundary, not a display hint. Protected mutations cover pause, resume, take control, hand back control, and stop. Pause/manual states suspend tracked child processes with `SIGSTOP`, hand-back/resume uses `SIGCONT`, and stop interrupts running children while transitioning queued and approval-blocked commands to `stopped`. New terminal requests resolve the controlling session server-side when the UI omits a session ID, so a paused or manually controlled session cannot be bypassed by an incomplete client payload. Every transition records an actor-labelled audit event; actor `0` remains the internal agent marker and authenticated user IDs remain human actions.

The session status enum is persisted through migration `0003_paused_workspace_sessions.sql`. The control-room session card stays visible beside live output and now exposes Pause/Resume, Take manual control/Hand back to agent, Stop session, approval, voice/text, and audit surfaces on desktop and Android layouts. The existing storage proxy is registered in server startup. Provider response classification is fail-closed: an HTTP 200 body containing an error or no usable choices is not an authenticated LLM success.

The redacted runtime validation report records exact classifications. Database, managed repository remote, MCP, managed storage presign, and built-in Manus LLM are `CONNECTED_AND_TESTED`. The configured OpenAI-compatible endpoint is `BLOCKED` by the observed invalid/expired sandbox-token response. GitHub adapter and browser/GUI adapter remain `BLOCKED`, and Android ChatGPT auto-attach remains `BLOCKED` without a supported authenticated connector/session bridge. The full universal acceptance claim remains open until the authorized SOLVEX repository, durable runner, browser/GUI, reconnect/handoff, and authenticated Android tests are demonstrated.
