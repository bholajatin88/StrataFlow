# StrataFlow
A multi-tenant cloud-native workflow and operations platform built with operations platform built with Angular, Typescript, Node.js, and PostgreSQL, featuring Claude AI integration fr automated ticket triage and document summarization.

# StrataFlow — Full-Stack Cloud & AI Workflow Platform

**StrataFlow** is an enterprise-grade, multi-tenant operations and workflow platform built with **Angular**, **Node.js (TypeScript)**, **PostgreSQL**, and **Anthropic Claude AI**. It enables teams to manage operational tickets/records, enforce role-based access, and automate triage and summarization using structured LLM outputs.

---

## 1. Tech Stack & Cloud Architecture

* **Frontend (`/client`):** Angular (v18/v19+ Standalone Components, Signals, Reactive Forms, TypeScript, Tailwind CSS) — *Hosted on Vercel*
* **Backend (`/server`):** Node.js, TypeScript, Express (or NestJS), Zod validation — *Hosted on Render*
* **Database & ORM:** PostgreSQL with Prisma ORM — *Hosted on Neon / Supabase (Free Tier)*
* **AI & Automation Layer:** Anthropic Claude SDK (`@anthropic-ai/sdk`) with structured JSON outputs & Model Context Protocol (MCP) tools
* **Authentication & Security:** JWT stored in `HttpOnly` secure cookies, Role-Based Access Control (`ADMIN`, `MEMBER`), CORS protection

---

## 2. Coding Standards & Architectural Rules

1. **Strict TypeScript:** No `any` types allowed across `/client` or `/server`. Share DTO interfaces where applicable.
2. **Modern Angular Patterns:**
   * Use **Standalone Components** only (no `NgModules`).
   * Use **Angular Signals** (`signal`, `computed`, `effect`) for local and service-level state management.
   * Use native control flow (`@if`, `@for`, `@switch`) instead of `*ngIf` / `*ngFor`.
   * Use functional `HttpInterceptorFn` for attaching auth headers/credentials and global error handling, and functional `CanActivateFn` for route guards.
3. **Layered Backend Architecture:**
   * Separate concerns strictly: `Routes -> Controllers -> Services -> Repositories (Prisma)`.
   * Validate all incoming `req.body`, `req.query`, and `req.params` using **Zod** schemas before hitting business logic.
4. **AI Guardrails:**
   * Never expose `ANTHROPIC_API_KEY` to the Angular client.
   * Enforce strict JSON schema output or tool-use validation on all Claude responses before saving to PostgreSQL.

---

## 3. Repository Structure

```text
strataflow/
├── client/                         # Angular Standalone Frontend
│   └── src/app/
│       ├── core/
│       │   ├── guards/             # AuthGuard, RoleGuard
│       │   ├── interceptors/       # Auth & Global Error HTTP Interceptors
│       │   ├── models/             # TypeScript interfaces (User, Workspace, Ticket)
│       │   └── services/           # AuthService, ApiService, WorkspaceStore (Signals)
│       ├── features/
│       │   ├── auth/               # Login, Register, One-Click Demo Login
│       │   ├── dashboard/          # Metrics overview & recent activity
│       │   ├── tickets/            # CRUD list, detail view, AI triage panel
│       │   └── settings/           # Workspace member & role management
│       └── shared/                 # Reusable UI components (badges, modals, loaders)
│
├── server/                         # Node.js + TypeScript Backend
│   ├── prisma/
│   │   ├── schema.prisma           # PostgreSQL database models
│   │   └── seed.ts                 # Pre-seeded demo workspace data
│   └── src/
│       ├── config/                 # Env validation (Zod), CORS, Prisma client
│       ├── controllers/            # HTTP request/response handlers
│       ├── middleware/             # JWT auth verification, RBAC, Zod validator, error handler
│       ├── routes/                 # Express/Nest route definitions
│       ├── schemas/                # Zod validation schemas
│       ├── services/               # Business logic & Anthropic Claude AI service
│       └── index.ts                # Server entry point
│
├── .gitignore
└── README.md
```

---

## 4. Phased Implementation Plan

### Phase 1: Project Setup & Database Foundation
- [ ] Initialize monorepo (`/client` with Angular CLI standalone, `/server` with Node + TypeScript).
- [ ] Configure PostgreSQL on Neon/Supabase and connect via Prisma ORM.
- [ ] Define `User`, `Workspace`, `WorkspaceMember`, `Ticket`, and `AiAuditLog` models in `schema.prisma`.
- [ ] Create `seed.ts` script to populate a ready-to-use Demo Workspace for recruiters.

### Phase 2: Authentication & Multi-Tenant Backend
- [ ] Build `/api/auth/register`, `/api/auth/login`, `/api/auth/demo-login`, and `/api/auth/logout` endpoints.
- [ ] Implement JWT signing and verification using `HttpOnly` cookies.
- [ ] Add middleware to ensure users can only query/modify records belonging to their `workspaceId`.

### Phase 3: Core CRUD & Angular Signal UI
- [ ] Build RESTful `/api/tickets` endpoints (`GET`, `POST`, `PATCH`, `DELETE`) with Zod validation and pagination.
- [ ] Build Angular `AuthService` and `TicketStore` using Angular Signals.
- [ ] Create responsive Angular views: Login (with One-Click Demo button), Ticket Board/Table, and Ticket Detail drawer.

### Phase 4: Claude AI Triage & Summarization Integration
- [ ] Create `AiService` on the backend using `@anthropic-ai/sdk`.
- [ ] Build `POST /api/tickets/:id/analyze` endpoint to classify priority (`LOW`, `MEDIUM`, `HIGH`, `URGENT`), generate a 2-sentence executive summary, and suggest next actions.
- [ ] Store AI outputs and token usage in `AiAuditLog` for observability.
- [ ] Add an "AI Triage" trigger button and streaming/loading UI state in Angular.

### Phase 5: Cloud Deployment & Documentation
- [ ] Deploy `/server` to Render with production environment variables.
- [ ] Deploy `/client` to Vercel with production API environment URL.
- [ ] Verify end-to-end CORS, cookie security (`SameSite=None; Secure`), and demo login flow.

---

## 5. Local Development Setup

### Prerequisites
* Node.js (v20+ LTS)
* PostgreSQL connection string (Neon or Supabase)
* Anthropic API Key (optional for Phase 4)

### Backend Setup (`/server`)
```bash
cd server
npm install
cp .env.example .env   # Add DATABASE_URL, JWT_SECRET, ANTHROPIC_API_KEY
npx prisma migrate dev --name init
npx prisma db seed
npm run dev
```

### Frontend Setup (`/client`)
```bash
cd client
npm install
ng serve
```

