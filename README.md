# StrataFlow

StrataFlow is a learning project for a multi-tenant operations platform. The
goal is for teams to manage tickets in separate workspaces, with role-based
access and optional Claude-assisted triage.

## Current checkpoint

- Angular standalone application with a placeholder page.
- Local Express API with a health check and a stateless Claude analysis endpoint.
- Prisma schema for users, workspaces, memberships, tickets, and AI audit logs.

**This is not production-ready.** Sign-in, authorization, ticket CRUD, audit
logging, migrations, demo data, and deployment are not implemented yet. The
schema describes tenant relationships, but does not enforce access control:
future database queries must be scoped and authorized by workspace.

The analysis endpoint is **unauthenticated and local development only**. The
server binds to `127.0.0.1` and refuses to start with `NODE_ENV=production`.
Do not expose it through a proxy or deploy it. Calls send the supplied text to
Anthropic and may incur costs; do not send sensitive data without appropriate
authorization. Results are not saved and no audit record is created yet.

## Local setup

Use Node.js 24 LTS (at least 24.15.0), npm, and an existing PostgreSQL database.
Keep credentials in `server/.env`, which is ignored by Git; never commit them.
On Windows, install it with `nvm install 24.17.0`. Select the version through
your normal shell setup or `nvm use 24.17.0` if your NVM symlink is configured.
The checked-in `.nvmrc` records the project version but does not install it.
NVM for Windows does not automatically read this file. If you use fnm's
automatic version switching, install the version separately with
`fnm install 24.17.0`.

### Server

```powershell
cd server
npm install
Copy-Item .env.example .env
```

Edit `.env` locally. Set `DATABASE_URL` to your PostgreSQL connection string,
and set `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` to your key and an available
Claude model when you want to make real AI calls. A database is not required
to start the API. AI requests return 503 until both AI settings are supplied.

```powershell
npm run prisma:validate
npm run prisma:generate
# When a development database is available, create and apply the first migration:
npx prisma migrate dev --name init
npm run dev
```

The API listens at `http://127.0.0.1:3000` by default. In another PowerShell:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/health
Invoke-RestMethod http://127.0.0.1:3000/api/analysis -Method Post `
  -ContentType 'application/json' `
  -Body '{"text":"A customer cannot access their account."}'
```

The analysis response contains `priority`, `summary`, and `nextActions`.
Input and Claude's tool output are validated. The UI does not call this API yet.

### How the backend is organized

- **Routes** map API URLs to controllers.
- **Controllers** validate requests and translate service results into HTTP
  responses; **schemas** define the expected input and output.
- **Services** contain the analysis logic and call Claude.
- **Middleware** handles malformed requests and unexpected errors centrally.

There is no repository layer yet: the current analysis endpoint does not read
or write the database. Prisma repositories will be added when needed for
authentication and tickets.

### Client

```powershell
cd client
npm install
npm start
```

Open the address printed by Angular. Run `npm run build` in either project
and `npm test` in `server` to check the foundation.

## Planned tech stack and cloud architecture

- **Frontend (`client`):** Angular standalone components, signals, reactive
  forms, TypeScript, and Tailwind CSS; planned hosting on Vercel. Tailwind has
  not been configured yet.
- **Backend (`server`):** Node.js, TypeScript, Express, and Zod validation;
  planned hosting on Render.
- **Database and ORM:** PostgreSQL and Prisma; Neon or Supabase free tier are
  potential hosted database options. Prisma defines the schema and generates
  a type-safe client; migrations apply schema changes to PostgreSQL.
- **AI and automation:** Anthropic Claude SDK with validated structured JSON
  output; Model Context Protocol (MCP) tools are a future possibility.
- **Authentication and security:** planned JWTs in `HttpOnly`, secure cookies;
  `ADMIN` and `MEMBER` roles; CORS protection and tenant-scoped access.

## Coding standards and architectural rules

1. **Strict TypeScript:** avoid `any` across client and server; share DTO
   interfaces where appropriate.
2. **Modern Angular:** use standalone components, signals for local and
   service-level state, native control flow (`@if`, `@for`, `@switch`),
   functional HTTP interceptors for credentials and global error handling,
   and functional route guards.
3. **Layered backend:** as the API grows, separate routes, controllers,
   services, and Prisma repositories. Validate request bodies, query parameters,
   and route parameters with Zod before business logic.
4. **AI guardrails:** never expose `ANTHROPIC_API_KEY` to the client; validate
   structured Claude output before storing it.

## Intended repository structure

The client and server scaffolds exist, but most feature directories below are
planned rather than implemented.

```text
strataflow/
├── client/                        # Angular standalone frontend
│   └── src/app/
│       ├── core/                  # Guards, interceptors, models, services
│       ├── features/
│       │   ├── auth/              # Login, registration, demo login
│       │   ├── dashboard/         # Metrics and recent activity
│       │   ├── tickets/           # List, detail, AI triage
│       │   └── settings/          # Workspace members and roles
│       └── shared/                # Reusable UI components
├── server/
│   ├── prisma/                    # Schema, migrations, future seed script
│   └── src/                       # API, configuration, middleware and layers
├── .gitignore
└── README.md
```

## Phased implementation plan

### Phase 1: Project setup and database foundation

- [x] Initialize Angular and Node/TypeScript projects.
- [x] Define `User`, `Workspace`, `WorkspaceMember`, `Ticket`, and `AiAuditLog`
  models in the Prisma schema.
- [x] Add a local-only, stateless Claude analysis endpoint with validation.
- [ ] Configure a PostgreSQL connection and create/apply the first migration.
- [ ] Create a seed script with a demo workspace.

### Phase 2: Authentication and multi-tenant backend

- [ ] Implement `/api/auth/register`, `/api/auth/login`, and
  `/api/auth/logout`; registration creates a workspace and administrator
  membership. Users may belong to multiple workspaces.
- [ ] Implement JWT signing and verification using `HttpOnly` cookies.
- [ ] Ensure users can only query and modify data in authorized workspaces.
- [ ] Add a demo login only after defining isolation, reset, and abuse controls.

### Phase 3: Core CRUD and Angular signals UI

- [ ] Implement paginated `/api/tickets` REST endpoints (`GET`, `POST`,
  `PATCH`, `DELETE`) with Zod validation.
- [ ] Build Angular `AuthService` and `TicketStore` using signals.
- [ ] Build login, ticket board/table, ticket detail drawer, dashboard, and
  workspace member and role management views.

### Phase 4: Claude AI triage and summarization

- [ ] Add an authorized `POST /api/tickets/:id/analyze` endpoint that classifies
  priority (`LOW`, `MEDIUM`, `HIGH`, `URGENT`), produces a two-sentence
  executive summary, and suggests next actions.
- [ ] Store validated AI output and token usage in `AiAuditLog`, with suitable
  rate limits and observability.
- [ ] Add an AI triage trigger and streaming/loading state in Angular.

### Phase 5: Cloud deployment and documentation

- [ ] Deploy the server to Render and the client to Vercel, with production
  environment variables and an API URL.
- [ ] Verify end-to-end CORS and cookie security, including
  `SameSite=None; Secure` where cross-site cookies are required.
- [ ] Verify the demo login flow after its security controls are implemented.
