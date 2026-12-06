# StrataFlow

StrataFlow is a learning project for a multi-tenant operations platform. The
goal is for teams to manage tickets in separate workspaces, with role-based
access and optional Claude-assisted triage.

## Current checkpoint

- Angular sign-in, email verification, first-workspace setup, and ticket
  management UI.
- Local Express API with a health check and a stateless Claude analysis endpoint.
- Backend Supabase email/password authentication, email-code verification,
  revocable application sessions, and verified-user workspace setup.
- Workspace-scoped ticket CRUD with membership checks and pagination.
- Prisma schema for users, workspaces, memberships, tickets, application
  sessions, AI audit logs, and general audit events.

**This is not production-ready.** Member and role management and complete audit
logging are not implemented yet. Deployment, account rate limiting, database
migrations, and live authentication integration still need verification. Ticket
routes check workspace membership; future data access must also be scoped and
authorized by workspace.

The analysis endpoint is **unauthenticated and local development only**; it is
not registered when `NODE_ENV=production`. Development binds to `127.0.0.1`.
Production startup requires explicit opt-in and HTTPS configuration, but must
not be used with production data until proxy and integration checks are complete.
Do not expose the development server publicly. Analysis calls send the supplied
text to Anthropic and may incur costs; do not send sensitive data without appropriate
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
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Edit `.env` locally. Set `DATABASE_URL` to your PostgreSQL connection string.
For authentication, set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and
`CLIENT_ORIGIN` to your Supabase project URL, publishable key, and exact
frontend origin. Set `SESSION_ENCRYPTION_KEY` to a random 32-byte key encoded as
64 hexadecimal characters. Generate one locally with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Treat the output as a secret: put it in `server/.env`, never commit or share it,
and use a different key for each environment. Keep the key stable across
restarts and instances. Changing it makes existing provider credentials
unreadable, so users must sign in again; key rotation is not implemented.
Set `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` only when you
want to make real Claude calls. A database is not required to start the API;
workspace setup and session membership lookup do require one.

Registration through the application API is disabled by default. To allow it
for local development, set `REGISTRATION_ENABLED=true` in `server/.env` and
restart the server; only `true` and `false` are valid values. Existing users
can still sign in, verify their email, and request a replacement code when
registration is disabled. The API flag does not prevent direct Supabase
sign-ups: also disable sign-ups in Supabase when registration must be closed.

```powershell
npm run prisma:validate
npm run prisma:generate
# When a development database is available, apply the checked-in migrations.
# Stop if Prisma proposes a reset of a database containing data you need.
npx --no-install prisma migrate dev
npm run prisma:generate
npm run dev
```

Run Prisma commands from `server`, where the project's Prisma version is
installed. Prisma 7 reads database settings through `prisma.config.ts`, and
does not regenerate the client automatically after migrations.

The checked-in migrations include application sessions and a general audit
events table. Session records store a hash of a random browser
token and encrypted provider tokens, never plaintext tokens. Session identity
IDs refer to Supabase users rather than the local `User` table, since users can
sign in before creating a workspace. Successful workspace creation and ticket
mutations write audit events in the same transaction as the change; the change
fails if the audit event cannot be saved. Authentication and failed-operation
auditing remain unimplemented. Audit events' optional identity and workspace
identifiers have no foreign keys so that failed
authentication and deleted entities can still be recorded. Future audit code
must avoid passwords, tokens, cookies, and raw request bodies.

Audit events older than 90 days are automatically deleted in batches when the
API runs with `DATABASE_URL` configured. Cleanup starts at server startup and
then runs daily; errors are logged and retried hourly. A sleeping or stopped
server cannot run cleanup, so deletion may be delayed until it starts again.
Apply the audit-retention index migration before starting this version.

### Development demo data

After applying migrations, you can seed 10 confirmed Supabase users, 5
workspaces, and 100 tickets with varied statuses and priorities. Each workspace
has an admin and three members; users belong to multiple workspaces. These are
separate accounts and workspaces, not additions to your existing account.

Use **only a disposable development Supabase project and database**. The seed
uses a Supabase secret/service-role key, which bypasses normal authorization;
never expose it to the client or commit it. The accounts all use the same
password and are confirmed without sending verification emails. Use an actual
base email address under your control: Supabase rejects example/test domains.
The script generates plus-addresses such as
`you+strataflow-demo-1@your-domain.com` through `you+strataflow-demo-10@your-domain.com`.
Use an address without an existing plus tag.

In PowerShell, from `server`, with `DATABASE_URL` and `SUPABASE_URL` configured
for development in `.env`:

```powershell
$env:SEED_SUPABASE_SECRET_KEY = ([System.Net.NetworkCredential]::new('', (Read-Host 'Development Supabase secret key' -AsSecureString))).Password
$env:SEED_DEMO_PASSWORD = ([System.Net.NetworkCredential]::new('', (Read-Host 'Demo password (12-128 characters)' -AsSecureString))).Password
$env:SEED_DEMO_EMAIL = Read-Host 'Base email address for demo users'
$env:SEED_DEMO_CONFIRM = 'yes'
npm run seed:demo
Remove-Item Env:\SEED_SUPABASE_SECRET_KEY, Env:\SEED_DEMO_PASSWORD, Env:\SEED_DEMO_EMAIL, Env:\SEED_DEMO_CONFIRM
```

Sign in using a generated plus-address and the password you entered. The
Supabase project's password policy also applies. Reruns preserve existing demo
records and edits, recreate missing seed records, and do not reset existing
accounts' passwords. Use the same base email on reruns. The script refuses
conflicting IDs instead of overwriting unrelated records. Supabase and
PostgreSQL are separate systems: if seeding fails partway through, already
created Supabase accounts remain; fix the error and rerun. No existing data is
deleted. This is a seed script, not a Prisma migration.

For VS Code debugging, choose **Debug server** in Run and Debug. The launch
configuration works when either the repository root or `server` is opened as
the workspace. It uses the same local environment file as `npm run dev`.

The API listens at `http://127.0.0.1:3000` by default. In another PowerShell:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/health
Invoke-RestMethod http://127.0.0.1:3000/api/analysis -Method Post `
  -ContentType 'application/json' `
  -Body '{"text":"A customer cannot access their account."}'
```

The analysis response contains `priority`, `summary`, and `nextActions`.
Input and Claude's tool output are validated. The UI does not call this API yet.

### Authentication checkpoint

Supabase handles passwords and verifies identities; Neon/PostgreSQL stores
workspace memberships. In Supabase, enable **Confirm email** and configure the
sign-up email template to show the `{{ .Token }}` code instead of
the default confirmation link. Copy the reference
[confirmation template](server/email-templates/confirm-signup.html) into
**Authentication > Email Templates > Confirm signup**, with the subject
`Verify your StrataFlow email`. Supabase sends the emails; changes to the
reference file are not applied automatically. Configure email delivery and rate
limits in Supabase. Do not put a service-role key in the application.
Set **Authentication > Sign In / Providers > Auth Providers > Email > Email OTP
expiration** to 600 seconds. Set `VERIFICATION_CODE_EXPIRY_SECONDS` in
`server/.env` to the same value (it defaults to 600 if omitted), and keep any
expiry text in the Supabase email template aligned. Restart the server after
changing this setting. It only controls the displayed value and does not change
Supabase's expiry.
Supabase enforces this expiry; changing it also affects other email links,
including recovery and invitations.
Supabase's default email service is restricted to project team addresses and
has a low sending limit. Configure a custom SMTP provider before testing with
other addresses; see [Supabase SMTP documentation](https://supabase.com/docs/guides/auth/auth-smtp).

The local flow is:

1. If registration is enabled, `POST /api/auth/register` with JSON `email` and `password`.
2. `POST /api/auth/verify-email` with JSON `email` and the numeric `code`
   (6 to 10 digits, matching your Supabase configuration).
   If a code is missed or expired, use `POST /api/auth/resend-verification`
   with JSON `email`, or choose **Resend verification code** on the
   verification screen. The response does not confirm whether the address is
   registered; Supabase enforces its sending rate limits.
3. `POST /api/auth/login` with JSON `email` and `password`.
   If Supabase reports an unverified email, the UI opens verification with the
   email filled in; it does not automatically resend a code.
4. `GET /api/auth/me` reports the verified user and whether workspace setup
   is needed. `POST /api/auth/workspace` with JSON `name` creates the first
   workspace and admin membership together.
5. `POST /api/auth/refresh` checks the application session and refreshes the
   provider credentials when needed. `POST /api/auth/logout` revokes the
   application session, clears the cookie, and asks Supabase to revoke its
   session.

The Angular UI implements this flow and restores sessions when the page loads.
These endpoints require a working Supabase project; workspace operations also
require migrated PostgreSQL. Authentication tests use mocked providers and do
not verify connectivity to either service.

For local password recovery, set Supabase's **Authentication > URL Configuration
> Site URL** to the exact frontend origin (for example `http://127.0.0.1:4200`),
and copy [the recovery template](server/email-templates/reset-password.html)
into **Authentication > Email Templates > Reset password**. The template must
use `{{ .TokenHash }}` and link to that frontend; the default confirmation URL
does not implement this flow. Configure email delivery as described above.
Changing the Site URL may affect other Supabase emails and redirect defaults.
From sign-in, choose **Forgot password?** and request a link. The app shows a
generic confirmation without revealing whether the email address is eligible.
Open the link in the same configured frontend and enter a new password. The
recovery token is held in the URL fragment and removed from the address bar
when the app loads; if
the page is refreshed before submission, reopen the email link. A link can
only be used once; if the provider rejects the new password or the reset fails
after verification, request a new link. Supabase's password policy also applies.
Before updating a password, the app revokes the user's application sessions and
asks Supabase to revoke its sessions. Existing Supabase access tokens can remain
valid until expiry, but revoked application sessions are no longer accepted by
the app. Do not use this local HTTP flow for real accounts: HTTPS and production
security review are still required.

Server error logs include Supabase operation, HTTP status, and provider error
code when available. For recognized registration failures, they may also
identify email delivery or provider database failures. Supabase's SDK may not
provide an error code for HTTP 500 responses; check the project's Auth logs
for more detail. Application logs do not include request bodies or raw
provider error messages. Review any logs for sensitive information before
sharing them.

For local development, use the same host (`127.0.0.1`) for the frontend and
API. Requests to the auth API must include credentials, and state-changing
requests must send an `Origin` matching `CLIENT_ORIGIN` and
`X-StrataFlow-Request: 1`. The custom header forces browser cross-origin
requests through CORS preflight; do not broaden the allowed origin without a
security review. Cookies are HttpOnly
and SameSite=Strict. `SECURE_COOKIES` defaults to `false` for local HTTP; set
it to `true` when using HTTPS and an HTTPS `CLIENT_ORIGIN`. Production startup
requires `PUBLIC_SERVER_ENABLED=true`, `SECURE_COOKIES=true`, an exact HTTPS
`CLIENT_ORIGIN`, and valid database, Supabase, and session-key configuration; it
binds to `0.0.0.0` and the configured `PORT`. Use isolated staging resources
first; the opt-in does not mean the deployment is verified.

Production limits email-based registration, sign-in, email verification,
verification resend, and recovery requests together to 20 attempts per account
per 15-minute window. Counters are shared through PostgreSQL and use a keyed
hash rather than storing the email. A database failure blocks these requests.
This account limit does not provide IP-based protection and can temporarily
block a targeted account. Recovery-link submission has no account identifier
and is not covered by this limit. Provider limits and further abuse controls
remain important. Expired counters are cleaned automatically while the server
is running.

The Render static client must proxy `/api/*` to the server without a browser
redirect, preserving methods, request headers and cookies. Place that rewrite
before the Angular catch-all. Verify this with staging data before use: Render's
separate `onrender.com` hostnames are different sites, so direct cross-site
requests do not meet the `SameSite=Strict` cookie design. Check login, session
restoration, logout, CSRF rejection and cookie flags in a browser.
Application sessions expire after 30 minutes of inactivity or one hour after
sign-in, whichever comes first. The **Manage sessions** screen lists active
devices and lets users end other sessions. Revocation is checked on protected
requests; an operation that already passed authorization can still finish.
Session refreshes serialize per session in PostgreSQL. Database or identity
provider failures block authentication; a failed refresh may require signing in
again. Existing browser sessions from before this change cannot be reused.
Logout also asks Supabase to revoke the provider session; already-issued
provider access tokens can remain usable until they expire.

### Ticket API

After signing in and completing workspace setup, use
`/api/workspaces/:workspaceId/tickets` to list or create tickets. The list
accepts `page` (default 1) and `limit` (default 20, maximum 100). Use
the response's `hasNextPage` flag to navigate; the API does not return a total
count. Use
`/api/workspaces/:workspaceId/tickets/:ticketId` to get, update, or delete a
ticket. `ADMIN` and `MEMBER` workspace members can create and edit tickets;
only `ADMIN` can delete them. Requests from non-members return 404. Ticket lookups and changes are always scoped to
the requested workspace. State-changing requests require the configured Origin.

Ticket creation requires `title` and `description`; `status` and `priority`
are optional. Updates accept any non-empty subset of those fields. Tests mock
identity and persistence; database integration must still be verified.

### How the backend is organized

- **Routes** map API URLs to controllers.
- **Controllers** validate requests and translate service results into HTTP
  responses; **schemas** define the expected input and output.
- **Services** contain application logic and call Claude or Supabase.
- **Repositories** isolate Prisma workspace and ticket queries.
- **Middleware** handles malformed requests and unexpected errors centrally.

### Client

```powershell
cd client
npm install
npm start -- --host 127.0.0.1
```

Open `http://127.0.0.1:4200` (or the address printed by Angular) and ensure
`CLIENT_ORIGIN` matches it exactly. Angular's local development server proxies
`/api` requests to `http://127.0.0.1:3000`; start the API separately. Create an
account, enter the emailed code, sign in, and create your first workspace.
Choose a workspace to list, create, view, edit, or delete its tickets. Select
**View** to read the full ticket, or **Create ticket** or **Edit** to open a
separate form view. Use the back button to return. The list reloads after a
successful change. Deleting a
ticket also deletes its related AI audit logs. The ticket list is paginated;
the API reports whether another page exists without returning a total count.

Each frontend `/api/` HTTP request times out after 60 seconds. Session refresh
and a subsequent retry are separate requests, each with its own limit. A
timed-out change may still complete on the server, so check the result before
retrying.

Run `npm run build` in either project and `npm test -- --watch=false` in
`client` or `npm test` in `server` to check the foundation.

## Planned tech stack and cloud architecture

- **Frontend (`client`):** Angular standalone components, signals, reactive
  forms, TypeScript, and Tailwind CSS; a Render static site is configured,
  with Vercel as an alternative. Tailwind has not been configured yet.
- **Backend (`server`):** Node.js, TypeScript, Express, and Zod validation;
  planned hosting on Render.
- **Database and ORM:** PostgreSQL and Prisma; Neon or Supabase free tier are
  potential hosted database options. Prisma defines the schema and generates
  a type-safe client; migrations apply schema changes to PostgreSQL.
- **AI and automation:** Anthropic Claude SDK with validated structured JSON
  output; Model Context Protocol (MCP) tools are a future possibility.
- **Authentication and security:** Supabase Auth and backend-managed HttpOnly
  cookies; planned production-secure cookies, `ADMIN` and `MEMBER` roles,
  CORS protection and tenant-scoped access.

## Coding standards and architectural rules

1. **Strict TypeScript:** avoid `any` across client and server; share DTO
   interfaces where appropriate.
2. **Modern Angular:** use standalone components, signals for local and
   service-level state, native control flow (`@if`, `@for`, `@switch`),
   functional HTTP interceptors for credentials and global error handling,
   and functional route guards. Keep shared session models in `core/models`
   and feature-specific models, forms, and validators with their feature.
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
│       │   ├── workspaces/        # Workspace setup and management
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
- [x] Create a seed script with demo workspaces.

### Phase 2: Authentication and multi-tenant backend

- [x] Implement backend registration, email-code verification, login, refresh,
  logout, and first-workspace setup using Supabase and HttpOnly cookies.
- [x] Build the Angular sign-in and onboarding UI.
- [ ] Integrate and verify the flow with real Supabase and PostgreSQL services.
- [ ] Complete production cookie, CSRF, and session security review.
- [ ] Extend workspace authorization to all future tenant data and add
  admin-only member management.
- [ ] Add a demo login only after defining isolation, reset, and abuse controls.

### Phase 3: Core CRUD and Angular signals UI

- [x] Implement paginated workspace-scoped ticket endpoints (`GET`, `POST`,
  `PATCH`, `DELETE`) with Zod validation.
- [ ] Verify ticket CRUD and isolation against a real development database.
- [x] Build Angular `AuthService` using signals.
- [ ] Build Angular `TicketStore` using signals.
- [x] Build a basic ticket list with create, edit, and delete forms.
- [ ] Build a ticket detail drawer, dashboard, and
  workspace member and role management views.

### Phase 4: Claude AI triage and summarization

- [ ] Add an authorized `POST /api/tickets/:id/analyze` endpoint that classifies
  priority (`LOW`, `MEDIUM`, `HIGH`, `URGENT`), produces a two-sentence
  executive summary, and suggests next actions.
- [ ] Store validated AI output and token usage in `AiAuditLog`, with suitable
  rate limits and observability.
- [ ] Add an AI triage trigger and streaming/loading state in Angular.

### Phase 5: Cloud deployment and documentation

- [ ] Deploy the server to Render and connect it to the Render static client
  (or a Vercel alternative), with production environment variables and an API
  URL.
- [ ] Verify end-to-end CORS and cookie security, including
  `SameSite=None; Secure` where cross-site cookies are required.
- [ ] Verify the demo login flow after its security controls are implemented.
