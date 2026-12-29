# Orbit Workspace — Cloudflare OS Free Edition
**Deployable, reduced-scope, Cloudflare-native personal AI workspace in this fork.**

[Original Cloudflare OS](https://github.com/cloudflare/cloudflare-os) uses Dynamic Workers to execute AI-generated gadgets in isolated sandboxes. Its backend has a `worker_loaders` binding, which requires Workers Paid. This independent edition is outside the upstream monorepo's packages/* build/release pipeline. The original source is preserved, but the free edition never loads or executes arbitrary generated programs.

## Workspace Plus v2

Read the [v2 feature, migration, integration and backup guide](V2_GUIDE.md) before deployment. **Apply migration 0003 before deploying v2** to the existing D1 database. Browser-side file import (TXT/CSV/XLSX/text-PDF), lexical document retrieval, model selection, daily automation and backups are included; Google Drive/Telegram/MCP are optional and need separate owner configuration. This is a bounded implementation and not a full upstream OS port.

## What works in the Free Edition

| Area | Implementation |
|---|---|
| Hosting | Normal Workers + Static Assets, HTTPS via workers.dev |
| Authentication | Private single-user access token; signed HttpOnly session; origin validation |
| Database | One D1 database, prepared SQL, three migrations |
| AI assistant | Persistent conversations; allowlisted free-eligible Workers AI models; optional saved-note context |
| Knowledge | Notes, text search, edit, delete, bounded lexical retrieval |
| Tasks | Create, complete, delete, due dates |
| Gadgets | Editable tables, checklists, mind maps, KPI dashboards and documents |
| AI gadget generation | Strict, bounded JSON for predefined gadget types; no code execution; shares chat quota |
| Backups | Workspace JSON export and individual gadget export |
| UI | Responsive desktop/mobile shell, usage meter, note and gadget editors |
| Tests | Node SQLite-backed request tests; optional Playwright browser test with mock bindings |

**Not included:** unrestricted original Gadgets/Blueprints runtime, autonomous external tools, third-party Gatekeepers/OAuth plugins, arbitrary MCP tool execution, multi-user sharing, live web research, semantic vector RAG, and original OS scheduling. These need separate investigation or a paid dependency. A local document stores plain text; a data table does not execute formulas. AI suggestions are not factual data sources.

## Cost and limits (read before deploying)
As of December 2026 the free plan includes ordinary Workers, D1 and an eligible Workers AI allowance. Workers Free currently allows 100,000 requests/day and 10 ms CPU per invocation. D1 Free includes 5 GB total storage, 5M rows read/day and 100K rows written/day. Workers AI has 10,000 neurons/day included for eligible models, account-wide. The application independently caps AI attempts to 5/day (configurable 1–10), chat output to 512 completion tokens and gadget output to 768 completion tokens. These are conservative controls, **not a neuron budget or a hard billing firewall on a paid account**. Other apps share the account's allowances.

Use a Cloudflare account on **Workers Free** and leave it on Free. Do not activate paid Workers, credits, paid models, R2, paid add-ons or the official OS installer. If a free limit is exhausted, requests may fail until reset. The app never automatically upgrades or falls back to a paid provider. Do not expect any external free-tier plan to remain unchanged forever.

The only runtime bindings in the tracked `wrangler.jsonc` are ASSETS, DB and AI, with one daily Cron Trigger. No Dynamic Workers, Containers, R2, KV or paid API credentials. The default model is `@cf/zai-org/glm-4.7-flash`, free-eligible when verified; model availability and limits can change. If it fails, check model availability and free allocation; do not upgrade just to get past an error.

## Recommended: GitHub Actions deployment

The original fork remains the source of truth. For Sathyamoorthy143/cloudflare-os, the workflow deploys only `free-edition/` to the existing Worker `orbit-workspace-free` and its dedicated D1 database. No new repository, Cloudflare Builds subscription, VPS, or persistent local process is needed.

### 1. Prepare the account once
In Cloudflare, verify Workers Free and create the dedicated normal Worker and D1 database **only if they do not already exist**. The existing project uses both names `orbit-workspace-free`; [the production address](https://orbit-workspace-free.sk143sathyabusiness.workers.dev) is free via workers.dev. The D1 schema must be initialized before authenticated use. Apply [0001_init.sql](migrations/0001_init.sql) and [0002_gadgets.sql](migrations/0002_gadgets.sql) in order in the dedicated D1 SQL console for a new empty database. Manual execution does not register migration history; maintain a record of schema changes and back up data before future migrations.

Create a Cloudflare **account API token** for **Specified Workers → orbit-workspace-free → Individual Workers Editor**. A token scoped to this Worker is preferable to account-wide Workers Scripts Edit. Do not grant account-wide D1 write, billing, DNS or administrative permissions. If deployment reports an authorization issue, inspect the actual missing permission before broadening the token. Rotate/revoke the token if compromised; do not commit it.

### 2. Configure GitHub Actions
In the existing fork under **Settings → Secrets and variables → Actions**:

| Type | Name | Value |
|---|---|---|
| Repository secret | `CLOUDFLARE_API_TOKEN` | The scoped Cloudflare API token |
| Repository variable | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID |
| Repository variable | `CLOUDFLARE_D1_ID` | UUID of the existing dedicated D1 database |

The workflow's deploy step receives the encrypted secret; dependency installation and tests do not. Deployment is restricted to the original fork and main branch, serializes runs, and constructs a gitignored explicit-ID Wrangler configuration to avoid auto-provisioning a different database. Initial schema changes are deliberately manual so the CI deployment credential does not need D1 write access.

### 3. Deploy and retry
Open [Deploy Free Edition to Cloudflare](https://github.com/Sathyamoorthy143/cloudflare-os/actions/workflows/free-edition-deploy.yml) in Actions, select **Run workflow**, choose `main`, and run. Future pushes to `free-edition/**` or the deployment workflow automatically redeploy. The deployment runs the local API/frontend contract tests, then uploads the Worker and its static assets. The post-deploy check verifies the actual frontend title and confirms that the API does not expose workspace data anonymously. An HTTP 503 with the specific initialization response is valid until the workspace login secret is configured; HTTP 401 is expected after setup.

GitHub Actions is the primary deployment mechanism; do not enable a second Cloudflare Builds deployment for this Worker. If a build fails, inspect its logs and retry after correcting the cause. Keep the account on Workers Free rather than accepting an upgrade. For an emergency rollback, use the Worker's Deployments history, or revert a reviewed code change on main.

### 4. Set your private login
Open the dedicated Worker in Cloudflare → Settings → Variables and Secrets → Add → **Secret**. Add `WORKSPACE_TOKEN` with a new cryptographically random 43–128-character URL-safe value (letters, digits, underscores and hyphens). Save it privately in a password manager; do not share it with anyone or put it in a repository, GitHub variable or issue. It is separate from the Cloudflare deployment API token. Generate a 43-character value locally with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Open the workers.dev URL and sign in. The workflow does not write or rotate the workspace login token. Confirm notes, tasks and gadgets persist after a refresh, and check eligible Workers AI usage using one small test message. If any free allowance is exhausted, stop and wait for the reset rather than upgrading.

## Manual recovery / alternate deployment (Wrangler on your laptop, actual hosting on Cloudflare)

**No local server remains running after deployment.** The laptop is only used to authenticate, upload and provision the Cloudflare app.

### 1. Install tools and check account
Install Git, Node.js 24 LTS and pnpm 11.17.0 (the project declares its package manager). If your Node distribution provides Corepack, run `corepack enable`; otherwise install pnpm using https://pnpm.io/installation. In PowerShell:

```powershell
git clone https://github.com/Sathyamoorthy143/cloudflare-os.git
cd cloudflare-os\free-edition
pnpm install --no-frozen-lockfile
pnpm test
pnpm exec wrangler login
pnpm exec wrangler whoami
```

Confirm the account is Workers Free in https://dash.cloudflare.com. Keep it on Free. Review `wrangler.jsonc` before creating resources; change the Worker and database name if the default names conflict with existing unrelated resources.

### 2. Deploy and provision database
```powershell
pnpm run deploy
pnpm run db:remote
```

The tracked configuration intentionally omits D1's account-specific database ID. Current Wrangler can auto-provision D1 on deploy; it may write the resolved ID into your local config. Verify the Worker and D1 database names and account before confirming any prompts. The migration command applies `0001_init.sql`, `0002_gadgets.sql` and `0003_workspace_plus.sql`; schema is not automatically created per request.

If the second command cannot resolve the database ID, copy the created database UUID from the D1 dashboard and follow the explicit-ID alternative below.

### 3. Initialize your private token
Generate a new cryptographically random 43-character URL-safe token (this is a master login token, NOT a Cloudflare API key):

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Save it in a password manager; do not commit it or post it in an issue/chat. Set it as a Worker secret at the interactive prompt:
```powershell
pnpm exec wrangler secret put WORKSPACE_TOKEN --config wrangler.jsonc
```
The API fails closed until this is configured. Open the HTTPS workers.dev URL printed during deployment and sign in. A custom domain is optional and not required for free hosting.

### Explicit-ID deployment alternative
If automatic provisioning is unavailable, create D1 manually (or reuse ONLY the database created for this app):
```powershell
pnpm exec wrangler d1 create orbit-workspace-free
pnpm run config -- YOUR_DATABASE_UUID orbit-workspace-free orbit-workspace-free
pnpm run db:remote:manual
pnpm run deploy:manual
pnpm exec wrangler secret put WORKSPACE_TOKEN --config wrangler.json
```
The config helper creates local, gitignored `wrangler.json` from the example. It refuses invalid UUIDs or overwrite. The deployment also builds the pinned PDF.js browser assets. Use actual names if changed. Do not accidentally deploy a separate Worker/database.

## Optional alternative: Cloudflare Builds (do not combine with GitHub Actions)
You can connect your GitHub fork through **Workers & Pages → Create application → Import a repository** (wording may vary). Use:
- Repository: `Sathyamoorthy143/cloudflare-os`
- Branch: `main`
- Worker/project name: `orbit-workspace-free` (must match the name in the tracked config)
- Root directory: `free-edition` **not the repository root**
- Build variables: `SKIP_DEPENDENCY_INSTALL=1`, `NODE_VERSION=24.19.0`
- Build command: `pnpm install --no-frozen-lockfile && pnpm test` (explicitly installs this independent workspace rather than the upstream monorepo)
- Deploy command: `pnpm run deploy`

Check that the account is Workers Free and inspect the provisioning screen; stop at any paid upgrade. The Git build uploads the app and provisions the D1 binding. After successful first deploy, initialize the D1 schema and access token using the CLI explicit-ID method (use the existing D1 ID; do not run create again), or apply the two SQL migrations in order in a newly created database and set `WORKSPACE_TOKEN` in the deployed Worker's Settings → Variables and Secrets. Wrangler migrations are preferable for tracking migration history.

### Fully hosted, 24/7 access (no keep-alive)
A deployed Worker is available on demand at its HTTPS `workers.dev` address; no process on your laptop or server is required and no external ping service is necessary. This is not an always-running background process. Availability is subject to Cloudflare service health and the shared free allowances. If AI usage reaches its limit, wait for the daily reset rather than upgrading. Do not choose a paid plan to increase runtime limits.

The dashboard-only setup can use the D1 console: after deployment, open the dedicated database identified in the Worker's Bindings tab and execute [0001_init.sql](migrations/0001_init.sql) followed by [0002_gadgets.sql](migrations/0002_gadgets.sql) and [0003_workspace_plus.sql](migrations/0003_workspace_plus.sql). This initializes a new empty database, not a restore. The SQL is idempotent, but manual execution does not register migration history; use Wrangler migrations for future managed changes. Set `WORKSPACE_TOKEN` from a secure password generator as a Worker **secret** in Settings > Variables and Secrets (43–128 random URL-safe characters using only letters, digits, underscores and hyphens); never place it in source code or build variables. In an existing Worker, verify its name matches the tracked config before enabling builds. A repository connection alone does not initialize data or authenticate users.

The dedicated GitHub Actions deployment workflow replaces manual deployment for this fork. The separate GitHub checks workflow tests code only. The original root project is still the upstream paid-dependency configuration; **never choose the root in Cloudflare Builds for Orbit**.

## First-run verification
1. In a signed-out window, visit `/api/state`; it must return 401 after secret initialization.
2. Sign in, create a note and task, refresh; both must persist.
3. Open Gadget studio. Create a manual table, mind map and KPI dashboard. Edit/save; reload and reopen.
4. Use the AI assistant and optionally include relevant notes. Confirm the source names and quota increment.
5. Create an AI gadget. Check that resulting structured data is editable, never executable. Validate generated numbers independently; a failed or invalid AI attempt still consumes one attempt, and it is never retried.
6. Export the workspace. Keep the JSON file private.
7. Check Workers, D1 and Workers AI metrics in your dashboard. Confirm plan stays Free. The free-plan label describes the edition, not a live account billing check.

## Security and data
Single-user only. Use a random token, HTTPS and optionally an additional Cloudflare Access policy. Sessions expire after 8 hours; sign-out clears the browser cookie, while token rotation invalidates all outstanding signatures. No shared accounts, arbitrary code or resource credentials. A public endpoint can still consume free requests if abused; Cloudflare protections and limits are not a promise of uptime.

Search across manually entered notes is lexical, not vector RAG. The model receives conversation context and, if explicitly selected, relevant note excerpts. Do not store or send regulated, corporate, trust or confidential data without proper authorization and service review. JSON export includes potentially sensitive data. This software is not independently security audited or production-certified.

## Development and tests
```sh
pnpm test
pnpm exec playwright install chromium
pnpm run test:browser
```
The first command runs real SQLite migrations against a D1-compatible test adapter; Workers AI is mocked. Browser smoke test uses a localhost-only HTTP adapter and tests login, note/task/gadget changes, persistence, chat and responsive width. Neither test deploys anything or calls paid APIs. Use the deployed URL to verify actual D1, Workers AI, Workers CPU and account limits.

GitHub Actions free-edition checks (if enabled for your fork) run contract and browser tests; they only use local mocks, not cloud resources. The existing upstream CI is separate. Test results and blockers are in [TEST_REPORT.md](TEST_REPORT.md).

## Update and cleanup
Push reviewed Free Edition updates to main; GitHub Actions tests and deploys them to the existing Worker. Review schema changes independently, and apply any required database migrations safely before deploying code that depends on them. Keep D1 backups before schema changes. v2 includes browser-side file import, full JSON backup and non-destructive merge restore. For a complete app removal, back up data first, delete only the free-edition Worker and its dedicated D1 database, not upstream or unrelated resources.

## Official documentation
- Dynamic Workers (paid): https://developers.cloudflare.com/dynamic-workers/pricing/
- Auto-provisioning: https://developers.cloudflare.com/changelog/post/2025-10-24-automatic-resource-provisioning/
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Model documentation: https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/
- Static assets bindings: https://developers.cloudflare.com/workers/static-assets/binding/

Orbit Workspace is an independent fork add-on, not an official Cloudflare product or a full Cloudflare OS port.

## Ask your spreadsheet

In **Documents**, choose an XLSX or CSV and select **Extract & preview**. For a workbook named Overall Meeting, Orbit starts with the first visible sheet and up to 10,000 rows. Check the selected sheet, range and heading row. The preset matches CURRENT STATUS first, keeps RUNNING, skips total labels, and removes identical full rows before retaining buyer, order, design, key dates, PO quantities, production and balances. Two sizes with the same order number remain distinct. Formula values come from the saved workbook.

Use **Choose columns and filter rows** to edit the preset, or apply it manually to another sheet. Rules can keep or omit exact comma-separated values from one column. Changing a rule clears the old preview and chat. Select **Apply rules** to review the counts. Optionally save one set of settings locally and reload it on matching headers.

Select **Ask about these rows** to use the filtered preview in Document chat. Try “How many orders?”, “Total sewing balance for buyer 55UK”, “Order 12019” or “Sewing pending for order 12019”. Choose totals with source rows, a paginated table, or a short answer. Local chat computes over the current selection. Use **Analyze** to specify fields and filters. Balances keep the sign in the workbook. Pending sums positive differences between PO and completed quantities per row and reports skipped missing pairs. Check skipped counts before using totals.

Spreadsheet calculations run locally. Optional AI assist can interpret a question and selected column headings. Only **Save to knowledge library** uploads the filtered preview to D1. For tables saved with rules, select a saved part and **Chat with rows** to reload the group. All parts must be present. Older library copies remain as originally imported. In **AI assistant**, enable indexed documents and select a specific document or part for a focused question. AI uses up to three matching excerpts per request, with fresh context each time. Use spreadsheet chat for complete totals. Search is lexical and does not train a model.

## Document chat in Orbit and GPU email links

Open a GPU usage link from an email and sign in to Orbit. Select **Document chat ↓** in the report or scroll directly below the personal budgets. The six usage bars still show the snapshot from the email. The link contains no document identifiers or file data.

**Documents** and the GPU report share one chat in the same tab. Switching between them keeps the current file, filters and conversation. **Open a file** reads a fresh local file. **Saved documents** reads the existing Orbit library. For imports, **Ask about these rows** opens the filtered preview without saving it. Changing import rules clears a conversation based on that preview. Refreshing, signing out or opening a separate tab requires selecting the source again.

## Private document chat at /rag

Open **/rag** on the deployed Worker or select **Open private document chat** from Documents. Use the existing Orbit access token. This view uses the same owner session and permissions as the full workspace. Keep the token private. The page has no general assistant, web search, tasks or notebook connections.

- **Open a file** reads on the current device. No file upload or chat history is stored by this page. For Overall Meeting, check the selected sheet, heading, displayed range and filter counts. Use File rules to adjust the selection or apply settings previously saved in Documents. Numeric questions work on the selected rows only.
- **Saved documents** loads a single source from the authenticated library. Named table groups require all parts. Reopen older, unstructured meeting files locally to use the row rules. The saved table reflects the rules used when it was indexed.
- Try **Sewing balance for buyer 55UK**, followed by **What about packing?**. The second question reuses the buyer and balance measure. Clear context starts a new subject. A new chat clears visible turns while retaining the file. Change clears the active source.
- Spreadsheet calculations support production terms and exact filters. Other tables support literal row lookups. Text retrieval matches significant words within the same passage. For saved text, the Worker can use one existing daily AI attempt to select among verified passages. Only the original excerpt is returned. If AI is unavailable or the allowance is exhausted, direct excerpts remain available. Local files use no AI quota.
- No answer means no supported match in this selection. Review the selected range, try exact words or simplify the question. Inspect source rows before relying on totals. An answer may omit missing numeric values, which are counted as skipped.

No new bindings, database migrations or subscription changes are required.

### Date questions in /rag

Ask “Total sewing balance of last Sunday” to compare **Ex Factory**, **Shipment**, **Sew Actual Date** and **PP Meeting Date** independently. Each result sums the saved balance for matching rows within the current file rules and row range. A row may match multiple fields, so avoid adding these results together. A historical balance as of a particular day requires a snapshot from that day.

- “Last Sunday” means the preceding Sunday using the current date in India, including when today is Sunday. You can also ask about today, yesterday, another weekday such as last Monday, or a specific day such as 27/12/2026 or 2026-12-27.
- Ask “Sewing balance for buyer 55UK on last Sunday” and then “What about packing?” to keep the buyer and date. Name one field explicitly to limit results, for example “Sewing balance by Shipment on 13 Dec 2026”.
- Use **Check date** to try another day. Expand the row count to inspect the original source rows. The report distinguishes missing columns, invalid dates, no matches and genuine zero balances. Blank dates do not match.

### Flexible spreadsheet questions

Use **Analyze** on the chat page to build or edit a calculation. You can group by a column, set dates, add up to eight simultaneous conditions, sort, and choose a result limit. Compute a sum, count, distinct count, average, median, minimum or maximum. Filter comparisons apply to individual rows before grouping. Ranking uses signed values and limits the displayed results. Overall totals cover all matching rows.

- Try “December order”, “December month order ready to ship”, “December orders by buyer”, “Average PO qty by buyer”, “Top 5 buyers by sewing balance” or “Orders from 01/12/2026 to 04/12/2026”.
- A named month uses the current year in India unless you supply one. Planned Shipment is the default month field. Change the date column in the answer to recalculate. An order means one buyer and order number pair. A split order can have different dates on different lines.
- Ready to ship requires a valid Goods Ready Date on the selected line and evidence of unshipped quantity for the order. Shipment completion checks all retained lines of the same buyer and order across the file selection. It compares shipped quantity with PO quantity and can use the Overall Meeting signed balance (shipped minus PO). An unknown shipment state is flagged separately. If the ready dates are empty, Orbit reports that readiness is unconfirmed and lets you view all orders. Packing alone never establishes readiness.
- Local spreadsheet mode is the default. **AI assist** lets Workers AI interpret unfamiliar questions. It receives the question and selected headings with the current date in India. It receives no row data, filename or chat history from the app. Text typed into the question and header row values are shared, so review your chosen headings. An AI attempt uses the existing daily allowance. Responses must match an allowlisted calculation format. All filtering and arithmetic run in the browser. Check the displayed filters or select **Edit calculation** to correct the interpretation. Analyze remains available locally without an AI call.

## Daily planner and external backups

**Tasks** now includes overdue, due-today, upcoming, unscheduled and completed views (India time), search, editing and overall completion progress. Task counts always come from D1; completing a task removes it from the default Open view. No AI calls are used.

The **Automation** view has two independent, revocable read-only capabilities. Creating a key requires confirming the workspace token; the key value appears once and only its SHA-256 digest is stored. Do not reuse a workspace/MCP token or share a key between deployments.

- **Report** — GET `/api/productivity/report` with `Authorization: Bearer <report key>`. Select counts only or task titles and due dates. Configure a scheduled n8n workflow at 09:00 and 17:30 Asia/Kolkata Monday–Saturday, with a confirmed recipient. The API never sends mail itself.
- **Backup** — GET `/api/productivity/backup` with the distinct backup bearer key. Choose tasks and notes or the full saved workspace. The restore-compatible version 3 JSON includes a unique backup ID, export timestamp, tasks, notes, and (for the full scope) saved chats, messages, gadgets and finalized indexed documents. Credentials, raw local files, draft imports and unsaved chat content are excluded. The endpoint rejects oversized snapshots instead of silently truncating them. Automatic snapshots are limited to 8 MB; use Settings → Download full backup for larger workspaces.

### Storage policy

Keep active working records in D1. Save a dated, private Google Drive snapshot daily via n8n (18:00 IST recommended), and store backup metadata only in Supabase. The optional SQL in [integrations/supabase-backup-index.sql](integrations/supabase-backup-index.sql) creates a restricted reference index. It has RLS enabled, no anonymous table access, and an insert-only RPC gated by a dedicated writer key. The administrator sets its SHA-256 digest in the private writer-key table. Use an n8n credential to provide the Supabase publishable key and the separate `x-orbit-index-key` header; never expose a service-role key to the frontend.

**n8n connection checklist**

1. Create separate private HTTP authorization credentials for report and backup. Each sends the matching Bearer value from Automation. Never put tokens in node URLs or execution logs. Set workflow timezone to Asia/Kolkata.
2. The scheduled mail workflow fetches the report, formats plain text (no document contents), and sends via the selected Gmail credential to an explicitly chosen address. Leave it unpublished until that address is set.
3. The backup workflow fetches the full snapshot, serializes it to UTF-8 JSON, computes SHA-256 and uploads it to a private Drive folder with a unique timestamped filename. Read Drive metadata and compare file size and SHA-256 checksum before recording the backup ID, Drive file ID, filename, counts and checksum in Supabase. Require an affirmative index response. Disable saved successful/manual/error execution payloads where possible. Never auto-delete Drive files or D1 records after upload.
4. Test with fictional data first. Confirm the Drive JSON can be downloaded, its SHA-256 matches the reference, and Settings → Restore accepts the file. Restore merges and skips existing IDs; it is not a replacement of the current database. Do not restore a backup from another workspace into a live one without review.

D1 remains the source of truth, and daily snapshots increase Drive storage use. Review retention and completed/older records periodically. Archiving or deleting active records requires a separate verified backup and owner decision. No automatic paid upgrades or transfers between personal and office deployments. Free plans have storage, request and inactivity limits, so monitor usage and backup failure history.
