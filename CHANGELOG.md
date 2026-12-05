# Changelog

All notable changes to Lawh are documented in this file.

## [1.8.2] - 2026-12-05

### Security
- **Scrubbed internal details from public landing page, `robots.txt`, and `llms.txt`:** Removed internal Settings/header wording from the public FAQ, switched `/robots.txt` to a default-deny public allowlist (so private app/API routes are never enumerated), removed live instance `/connect.md` and `/lawh.mjs` links from `/llms.txt`, and replaced the live origin in the preview URL bar with `https://lawh.example.com`.

## [1.8.1] - 2026-12-04

### Improved
- **Default Library view is now "In review":** Opening `/` filters pages to **In review** by default (with a one-click **Show all pages** action when none are in review, and `/?status=all` for viewing every status).
- **Project dropdown in the Pages nav:** Clicking **Pages** in the navigation bar opens a dropdown listing **All projects** and each of your projects so you can jump straight to a project-filtered view (`/?project=<slug>`).

## [1.8.0] - 2026-12-04

### Added
- **Opt-in public Worker landing page with full SEO (`Settings → Versions and export → Public landing page`):** Off by default so every self-hosted copy stays private and `noindex, nofollow`. When enabled by the owner:
  - Signed-out visitors at `/` (English) and `/ar/` (Arabic RTL) receive a server-rendered "Host your own private AI artifact vault" landing page with the **Sign in** (`/sign-in`) and **Another device** (`/device`) buttons in the top bar, while signed-in members still open their private library directly at `/`.
  - Serves full dynamic SEO bound to the copy's own origin: `canonical`, bidirectional `hreflang` (`en`, `ar`, `x-default`), Open Graph & Twitter Cards with a generated 1200×630 PNG social card (`/og.png`), JSON-LD (`WebSite`, `SoftwareApplication`, `HowTo`, `FAQPage`), `/robots.txt`, `/sitemap.xml`, and `/llms.txt` — all under strict CSP (`script-src 'self'; style-src 'self'`).
  - All private routes (`/p/*`, `/decisions`, `/comments`, `/settings/*`, `/sign-in`, `/device`, `/connect`, `/app-api/*`, `/v1/*`) remain strictly `noindex, nofollow` and auth-gated.

## [1.7.2] - 2026-12-03

### Changed
- **Per-question bookmarks only:** Removed per-choice (`option.section`) bookmark links from the UI, API schema (`Option`), and `SKILL.md` so each decision renders at most one bookmark jump pill. Legacy stored revisions with `option.section` are automatically stripped on read.

## [1.7.1] - 2026-12-03

### Improved
- **Decision bookmark link design:** Replaced the underlined `§` text link with a clean rounded pill button (`--s2` surface, hairline border with accent hover, crisp inline bookmark icon, muted `Jump to:` prefix, and bold primary-contrast section title) with no stray glyph or broken underlines.

## [1.7.0] - 2026-12-03

### Added
- **Full-screen image viewer with bottom horizontal decision dock:** Clicking any image to expand it now matches nearby bookmark anchors (`id`s and preceding headings) to the page's related decision and docks that decision along the bottom of the viewer with horizontal options, single-line notes, direct answer recording, collapse/expand toggle, and live updates as you step between pictures with `‹` / `›`.
- **Browser full-screen mode button:** Added a **Full screen** / **Exit full screen** toggle (`requestFullscreen()`) in the image viewer toolbar when supported by the browser.

## [1.6.1] - 2026-12-03

### Fixed
- **Decision bookmark link inline layout:** Wrapped `<Fill text="jumpToSection" />` inside a single `<span>` and aligned `.bookmark` to `baseline` so `"Jump to: <section title>"` flows naturally as one inline sentence instead of splitting `"Jump to:"` and the section title into separate flex columns.

## [1.6.0] - 2026-12-03

### Added
- **Decision & option links to page bookmarks:** Added optional `section` bookmark IDs on decisions (`decisions.section_id` via migration `0005_decision_section.sql`) and on individual options. Decisions and options now display jump-to-section links inside the page reader (scrolling to and briefly highlighting the target element, opening parent `<details>` if needed) and in the **Decisions** inbox (linking directly to `/p/{project}/{slug}#{section}` so opening the page scrolls straight to the bookmark). Decisions without an explicit `section` also auto-link when a page heading's `id` matches the decision `key`. Updating a decision's `section` bookmark alone preserves answered status without marking it `stale`.

## [1.5.1] - 2026-12-02

### Fixed
- **Dark-theme full-size image viewer background:** Set `color-scheme: dark` and `#0b0e11` directly on `.viewer-frame` and the sandboxed `/_lawh/viewer` document so Safari/WebKit no longer paints the viewer viewport solid white (and other browsers never flash white while loading).
- **Dark-page image background detection (`backgroundOf`):** Detect `color-scheme: dark` on `body`/elements as well as light foreground text colors (e.g., pages styled with dark CSS gradients or backdrops without `color-scheme: dark` on `<html>`), so transparent images and SVGs stay on Lawh's dark surface instead of falling back to pure white.

## [1.5.0] - 2026-11-28

### Added
- **Agent soft-delete & restore for pages:** Added `DELETE /v1/projects/{project}/pages/{slug}` and `POST /v1/projects/{project}/pages/{slug}/restore` (under `pages:write`) so agents own their pages end-to-end — soft-deleting removes a page immediately from Pages, Decisions, Comments, and search with a 30-day restore window, and restoring brings it back atomically while notifying open browsers live.
- **Agent CLI & skill commands (`delete`, `restore`, `archive`):** Added `node lawh.mjs delete <project> <slug>`, `node lawh.mjs restore <project> <slug>`, and `node lawh.mjs archive <project> <slug>`, and documented page cleanup after decisions in `SKILL.md`.

## [1.4.0] - 2026-11-28

### Added
- **Live browser updates over WebSockets:** Added person-authenticated `POST /app-api/live/ticket` and `GET /app-api/live` endpoints backed by the existing per-project `LiveProject` Durable Object, plus `live` status in `GET /app-api/me`.
- **Automatic UI syncing across screens:** Page views, the Decisions inbox, Comments, and Library now subscribe to live WebSocket pings (when **Live pings** is on), refresh on tab focus/visibility/bfcache restore and active-tab clicks, and fall back to 30-second polling when live pings are off — preserving unsaved drafts and avoiding iframe flicker until a new page version is published.
- **Prominent "Open page" link on Decisions cards:** Each card under **Decisions** now highlights its page link and includes an **Open page** button to jump straight to the page where the decision lives.
- **Background listening guidance in `SKILL.md`:** Documented running `lawh.mjs wait` / `lawh.mjs listen` in the background after publishing decisions so agents wake up automatically when people answer or comment.

### Fixed
- **Cloudflare Workers HTTP 101 WebSocket upgrades (`withHeaders`):** Stopped re-wrapping HTTP `101 Switching Protocols` responses in `new Response(...)`, which previously threw in Workers and prevented live WebSockets from connecting for both agents (`/v1/events/live`) and browsers (`/app-api/live`).

## [1.3.1] - 2026-11-27

### Improved
- **Code input auto-formatting on `/connect` and `/approve`:** Trims whitespace, forces uppercase letters, strips stray characters, caps at 8 letters, and automatically inserts the `-` dash after the 4th letter (without trapping Backspace).

## [1.3.0] - 2026-11-27

### Added
- **Self-updating agent CLI & skill (`lawh.mjs update`):** Any agent or teammate can run `node lawh.mjs update` to atomically download the latest `lawh.mjs` (and sibling `SKILL.md`, when installed as a skill) directly from their Lawh server.
- **Managed local skill installation & auto-refresh (`lawh skill install`, `lawh skill refresh`):** Owners can install the Lawh agent skill into local agent skill directories (`~/.agents/skills/lawh` and detected provider dirs, or `--dir <path>`) with `lawh skill install`; subsequent `lawh self-update` (or `install.sh`) runs automatically refresh every registered skill directory.

## [1.2.0] - 2026-11-26

### Added
- **Agent-proposed projects during `connect`:** Agents can pass `--project "<name>"` (and optional `--slug <slug>`) to `lawh.mjs connect` (`POST /v1/connect` optional `project` field). On `/connect`, the owner sees the proposed project pre-checked (editable or uncheckable) and approves creating the project and connecting the agent atomically in one click.
- **Owner-approved project creation for connected agents:** Connected owner agents can run `lawh.mjs project create "<name>" [--slug <slug>]` (`POST /v1/projects/requests` + `GET /v1/projects/requests/{id}`), printing an 8-letter code for `/connect`. Approving in the UI atomically creates the project and grants that agent's key access; refusing returns `403`.
- **Migration `0004_project_requests.sql`:** Added `project_requests` table with expiry/key indexes and owner-session DB triggers.

## [1.1.0] - 2026-11-26

### Added
- **Inline project creation on `/connect`:** Owners can create a new project directly inside the agent connection approval screen (with automatic URL address generation) and have it immediately selected for the agent, without leaving `/connect`.
- **Direct New project link on empty Library:** Owners signing in to a fresh instance with no projects yet see a direct link to create their first project.

### Changed
- **Single `Name` field everywhere:** Replaced separate English/Arabic name prompts and inputs with a single `Name` field in `lawh init` (instance name) and in the UI (`Settings → Projects` and `/connect`), auto-deriving the URL address from the name while keeping it editable. The UI itself remains bilingual (English / Arabic RTL).
- **Removed project creation from `lawh init`:** `lawh init` focuses solely on Cloudflare infrastructure, owner setup, and instance switch activation; projects are created in the web UI.

### Fixed
- **Mid-run Cloudflare OAuth token refresh:** `lawh` CLI commands now read the latest Wrangler OAuth token on each API request and automatically refresh and retry once on expired tokens or Cloudflare `Authentication error` (HTTP 401 / code 10000), preventing failures after `wrangler deploy` or pauses at interactive prompts.

## [1.0.2] - 2026-11-26

### Fixed
- **Bare custom domains in `lawh init`:** Accept bare hostnames (e.g. `lawh.example.com`) and optional trailing slashes in custom-domain prompts, automatically normalizing to `https://` while still rejecting `http://`, paths, queries, and fragments.
- **Secrets Store quota fallback (`maximum_stores_exceeded`):** Recognize Cloudflare's HTTP 400 `maximum_stores_exceeded` error in `isSecretsStoreUnavailable` so `lawh init` automatically falls back to Worker secrets when the account has already reached its Secrets Store limit.

## [1.0.1] - 2026-11-26

### Added
- **No-clone setup & update (`install.sh`):** One-command installer (`curl -fsSL https://raw.githubusercontent.com/Hamza-Labs-Core/lawh/main/install.sh | bash`) that unpacks tagged GitHub Releases into `~/.lawh/releases/`, activates `~/.lawh/app` atomically with rollback on failure, preserves `lawh.config.json`, generated Wrangler configs, and `.wrangler/`, and installs the `lawh` admin CLI wrapper into `~/.local/bin/lawh`.
- **Admin CLI commands (`scripts/lawh.mjs`):** Added `lawh login`, `lawh self-update`, and `lawh version`, automatic interactive `wrangler login` prompting during `lawh init`, Wrangler 4.164 `~/.wrangler` + token expiry alignment, and directly runnable managed recovery commands in `lawh upgrade`.

## [1.0.0] - 2026-11-26

Initial v1.0.0 release implementing the complete Lawh v1 specification (S1–S20):

### Core Platform & Security
- **Two-Worker Cloudflare architecture:** `lawh-app` (API, UI, D1 metadata, Queue producer/consumer, `LiveProject` Durable Object) and `lawh-content` (opaque-origin sandboxed page renderer backed by R2 and HMAC content tokens).
- **Strict sandbox & CSP:** Uploaded HTML pages run in `<iframe sandbox="allow-scripts">` with zero external network access, key/secret upload scanning (HTTP 422), and hostile-page browser tests across Chromium, Firefox, and WebKit.
- **Passkey authentication:** WebAuthn passkeys, sessions, cross-device code approval, owner setup, and ownership transfer.
- **Switches:** Server-enforced `instance` (off by default), `teams`, `webhooks`, and `live` switches.

### Reading Room, Decisions, Comments & Search
- **Pages & versions:** Three-step content-addressed publishing (`POST .../versions` → `PUT` blobs → `POST .../commit`), version history, soft delete with 30-day purge, version retention policy, and full ZIP export.
- **Full-size viewer:** Zoomable viewer for `<img>`, `<svg>`, and `<canvas>` elements with keyboard/touch navigation and focus restoration.
- **Decisions & multi-decider agreement:** Append-only decision history enforced by SQLite triggers, stale detection on wording changes, per-project `answersNeeded` agreement counts, answerer warnings, and decision progress views.
- **Comments:** Page- and section-anchored threads (surviving republishes), decider resolution, and agent replies.
- **Search:** FTS5 full-text search with consistent Arabic normalization and live autocomplete.
- **Bilingual & accessible UI:** Full English and Arabic RTL support with Arabic-Indic numerals, dark/light themes, PWA manifest/icons/shell-only service worker, and WCAG 2.2 AA verification (`axe-core`).

### Teams, People & Permissions
- **Teams & levels:** Team CRUD, project assignments, Viewer/Commenter/Decider/Manager levels, manager agent takeover, and exhaustive route-by-level permission matrix tests.
- **People lifecycle:** Single-use 3-day invite links, 1-day passkey reset links with post-reset agent key review, member removal, and CLI ownership transfer (`pnpm lawh owner transfer`).

### Agents, Events, Webhooks & Live Pings
- **Connect an agent:** Zero-copy browser code approval flow, server-hosted `/connect.md` skill, and zero-dependency Node `>= 22` CLI (`skills/lawh/lawh.mjs`).
- **Events & webhooks:** Ordered project event feed (`GET /v1/events`), signed HTTPS webhooks with host allowlists, Queue delivery with retries, and manual resend.
- **Live pings:** Per-project `LiveProject` Durable Object with HMAC WebSocket tickets broadcasting event sequence hints only, automatic 30s polling fallback when `live` is off, and `lawh wait` / `lawh listen` with kernel `fcntl.flock` cursor locking.

### Self-Hosting & Tooling
- **Self-hosting CLI:** `pnpm lawh init`, `upgrade`, `rollback`, `destroy`, `owner setup`, and `owner transfer`, plus fork-safe CI and `pnpm check:instance` to guard against committing instance config or secrets.
