# Self-hosting

Lawh is a repository people clone. Each copy runs in its owner's Cloudflare account, with its own hosts, owner, people, data and keys. Copies don't know about each other, and nothing reports back: no telemetry, no update server, no shared service.

## Install

Needs Node `>= 22.12`, pnpm (or Corepack), a Cloudflare account on Workers Paid, and no domain.

**Without cloning (recommended):**

```bash
curl -fsSL https://raw.githubusercontent.com/Hamza-Labs-Core/lawh/main/install.sh | bash
export PATH="$HOME/.local/bin:$PATH"   # add to ~/.zshrc or ~/.bashrc if needed
lawh init
```

`install.sh` unpacks the latest tagged GitHub Release into `~/.lawh/releases/` (activating `~/.lawh/app` atomically while preserving `lawh.config.json`, generated Wrangler configs, and `.wrangler/` on re-runs) and installs the `lawh` admin CLI wrapper into `~/.local/bin/lawh`.

**Or from a git clone:**

```bash
git clone https://github.com/Hamza-Labs-Core/lawh && cd lawh
pnpm install
pnpm lawh login
pnpm lawh init
```

`lawh init` uses the owner's own Wrangler sign-in and can be run again safely:

1. Asks for the instance name (en and ar) and hosts: `workers.dev` (default; registers a `workers.dev` subdomain first if the account does not have one yet) or the owner's domain.
2. Shows everything it will create, with the cost notes, and waits for a yes.
3. Creates D1, R2 and the queue, writes the Durable Object class into the generated Wrangler config (step 4 creates it), and generates the secrets on that machine.
4. Applies migrations and deploys both Workers with the `instance` switch off.
5. Asks for the owner's display name, creates the first project, turns the switch on after a yes, and runs `lawh owner setup`.

To use it, the owner tells an agent to connect ([README](README.md) section 3). To share the copy, the owner turns on `teams` in Settings, makes a team and sends invite links ([teams.md](teams.md)). `lawh owner transfer <member>` hands the copy to someone else.

## What each copy chooses

| Setting | Default | Where |
|---|---|---|
| Hosts (app and content) | Two `workers.dev` hosts | `lawh.config.json` |
| Instance name, accent color, icon | Lawh's | `lawh.config.json` |
| Default language and theme | English, dark | `lawh.config.json` |
| Secrets backend | Secrets Store; Worker secrets if the account has no room or access | `lawh.config.json` |
| Version retention | Keep all | Settings screen |
| Teams, webhooks, live pings | Off | Settings screen |
| Sign-in with an OpenID Connect provider | Off | `lawh.config.json` (`oidc`) |

`lawh.config.json` and the generated Wrangler configs are gitignored, so a fork never publishes its owner's hosts or resource ids. The repository holds only `lawh.config.example.json`. It has no account id, host, product name or login from anyone's instance, and a CI check enforces that.

**Hosts.** `workers.dev` is on the Public Suffix List, so two Workers of one account are same-site, as two subdomains of one domain are. The sandbox doesn't rely on the sites being different (security.md section 2). Passkeys belong to the app host: moving to another host needs `lawh owner setup` again, then a reset link for each member.

## Sign in with your own OpenID Connect provider

Optional, and off by default. A copy can also offer "Continue with …" next to passkeys, using any standard OpenID Connect provider the owner already runs or uses. Nobody is added by it: people still join from an invite, and a provider account signs in only once it is linked to a member.

1. Register Lawh with the provider as a web application with the redirect URI `https://APP/app-api/oidc/callback` (your app host), the authorization code grant, and PKCE. A public client needs no secret.
2. Add to `lawh.config.json`:

   ```json
   "oidc": {
     "issuer": "https://auth.example.com",
     "clientId": "lawh",
     "label": { "en": "Example", "ar": "مثال" },
     "clientSecret": false
   }
   ```

   `issuer` is exactly the provider's issuer (`https://`, with its path if it has one). `label` is the provider's name on buttons: "Continue with Example", "Link Example"; without it the issuer's host is shown. For a confidential client set `clientSecret` to `true` and store the secret before upgrading: with the Secrets Store, as `LAWH_OIDC_CLIENT_SECRET` in your store (`wrangler secrets-store secret create <store-id> --name LAWH_OIDC_CLIENT_SECRET --scopes workers`); with Worker secrets, `wrangler secret put OIDC_CLIENT_SECRET -c wrangler.app.jsonc`. Lawh never generates, prints or exports it.
3. Run `lawh upgrade`. It writes `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_LABEL_EN` and `OIDC_LABEL_AR` into the app Worker's vars (the content Worker gets none), and binds `OIDC_CLIENT_SECRET` when asked.
4. Each person links their provider account in Settings, or uses "Continue with …" on their invite or reset link. Existing passkey users keep everything: linking adds a way in to the same member.

To turn it off, empty `oidc.issuer` and upgrade again: the button and routes go, and linked sign-ins stay in the database unused. Changing the issuer leaves earlier links unused, so people link again.

## Upgrades

- **Managed (no-clone) install:** `lawh self-update && lawh upgrade` (or re-run `install.sh` if updating from `v1.0.0`, then run `lawh upgrade`).
- **Git clone:** `git pull && pnpm install && pnpm lawh upgrade`.

`upgrade` lists the pending migrations, records a D1 Time Travel bookmark and both Workers' current version ids, applies the migrations, deploys and checks both hosts. If a migration fails, it prints the one command that restores the bookmark. It doesn't use `wrangler d1 export`, which doesn't give a dump D1 can import again when the database has a virtual table such as the search index. Migrations only add or backfill, so the previous release still works on the new schema; `lawh rollback` puts each Worker back to its recorded version id, even if the upgrade stopped between the two. Cloudflare refuses a rollback across a Durable Object migration, so the class exists from the first release and no later release adds, renames or removes one. Breaking API changes get a new version (`/v2`), and releases follow semantic versioning with a changelog.

## Removal

`lawh destroy` offers Lawh's own export (a ZIP of JSON rows and page files, without the search index, which is rebuilt on import; import loads the rows before it adds the triggers, because old rows need not pass today's rules), asks for the instance name, then deletes only the resources this copy created.

Exports go to a folder outside the repository (`~/lawh-exports` by default). The command refuses a path inside the working tree.

## Forks

CI runs without any secret, so a fork's checks pass as they are. Deploying is always the owner's own command or workflow. `SECURITY.md` gives a private way to report a problem, and `CONTRIBUTING.md` the local setup: `pnpm dev` runs both Workers with local D1 and R2 and no Cloudflare account.

## Tests

`init`, `upgrade`, `rollback` and `destroy` run against a mock Cloudflare API that rejects what the real one rejects (including an export with a virtual table): a clean run, a run stopped at each step and started again, and a run beside resources that aren't Lawh's (never touched). Before a release, the author runs the whole cycle once against a throwaway Cloudflare account. Every release migrates a copy of the previous release's data.
