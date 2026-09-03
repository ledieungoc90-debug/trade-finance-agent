# Public Webhook Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deploy a tested HTTPS Feishu webhook for the finance agent at `cw.panvetortex.com`.

**Architecture:** A native Node.js HTTP adapter wraps the existing event handler. A minimal production composition root wires Feishu approval synchronization and metadata-only message logging, then Docker and the server's existing Caddy provide process supervision and TLS.

**Tech Stack:** TypeScript, Node.js 22, Docker Compose, Caddy 2, Vitest

## Global Constraints

- Secrets must remain outside Git and container images.
- Existing services and Caddy routes must remain available.
- Agent actions must never approve, allocate, or close finance records.

---

### Task 1: HTTP adapter and production composition

**Files:**
- Create: `src/http-server.ts`
- Create: `src/main.ts`
- Modify: `package.json`
- Test: `tests/http-server.test.ts`

**Interfaces:**
- Consumes: `createEventHandler`, `parseFeishuConfig`, `FeishuClient`, `BitableRepository`, `FeishuApprovalApi`, `syncExpenseApproval`, `FileIdempotencyStore`.
- Produces: `createHttpServer(handler)` and an executable `dist/main.js`.

- [ ] Write tests for health, challenge, invalid JSON, invalid token, method and path handling.
- [ ] Run `npm test -- tests/http-server.test.ts` and verify failure because the module is absent.
- [ ] Implement the native Node HTTP adapter with a 1 MiB JSON body limit.
- [ ] Implement production dependency wiring and metadata-only message logging.
- [ ] Add `build` and `start` scripts.
- [ ] Run the focused tests, full tests and `npm run typecheck`.
- [ ] Commit the working task.

### Task 2: Container and deployment assets

**Files:**
- Create: `Dockerfile`
- Create: `.dockerignore`
- Create: `deploy/compose.yml`
- Create: `deploy/Caddyfile.fragment`
- Modify: `docs/feishu-app-setup.md`

**Interfaces:**
- Consumes: `npm run build`, `npm start`, port `3000`.
- Produces: container `trade-finance-agent` on external network `deploy_default` and Caddy route for `cw.panvetortex.com`.

- [ ] Add a multi-stage non-root Node 22 image.
- [ ] Add Compose environment, persistent idempotency volume and health check.
- [ ] Add the exact Caddy site fragment and deployment documentation.
- [ ] Run `docker build` locally and verify `/health` from the container.
- [ ] Commit the working task.

### Task 3: Aliyun deployment and verification

**Files:**
- Remote: `/opt/trade-finance-agent`
- Remote modify: `/opt/quotation-pi/Caddyfile`

**Interfaces:**
- Consumes: GitHub repository, server-only `.env`, external Docker network `deploy_default`.
- Produces: `https://cw.panvetortex.com/health` and `https://cw.panvetortex.com/feishu/events`.

- [ ] Clone or update the repository under `/opt/trade-finance-agent`.
- [ ] Create the server-only environment file with mode `600`.
- [ ] Build and start the application container.
- [ ] Back up the Caddyfile and append the site only when absent.
- [ ] Validate Caddy configuration before reload.
- [ ] Verify container health, HTTPS health and a signed challenge request.
- [ ] Configure the Feishu callback URL only after HTTPS verification succeeds.

