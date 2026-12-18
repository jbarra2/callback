# Callback: log

Plans and changes, newest session last. Each entry says what the session set out to do, what was asked for, what was decided, and what was dropped. Rules and workflow are in `CLAUDE.md`.

## The plan, in summary

Callback is a local web app for one person's job search. It runs on one Windows machine, listens on `127.0.0.1` only, and keeps all personal data outside the repo.

**What it does**
1. **Posting intake.** Paste a posting. A model extracts the company, role, locations, work mode, stack, requirements (required or preferred), pay, deadline and more. Every field carries the exact quote it came from, and code checks each quote against the posting. zod validates the result, duplicates are caught, and the full text is saved. If the model fails, the posting is still saved for entry by hand.
2. **Tailored resumes.** Tailoring starts from a master resume that only the owner edits, and may only select, reorder, emphasize and reword it. A verifier in code rejects any rewrite that adds a number, a tool, a scope word or a merged bullet. A rejected line falls back to the master's wording. The owner reviews a side-by-side diff and approves it, and only then is it exported to DOCX and PDF (through LibreOffice in a locked-down container) and checked after export. There is also a no-model fallback.
3. **Tracking.** Saved, applied, interview, offer, rejected; follow-up dates; a "Today" page with follow-ups, deadlines and stale saved postings.
4. **Gaps.** What each posting asks for that the master doesn't show, and the gaps ranked across postings. They are shown to the owner, never added to a resume by the app.

**Stack.**
- TypeScript on Node 24, run directly (no build step).
- Express 5 with plain pages.
- PostgreSQL 18 in Docker Compose (`pg`, plain SQL migrations).
- zod 4 for every check.
- The Anthropic SDK, `yaml`, `docx` and `diff`.
- vitest for tests.

**Models.** Claude Sonnet 5.5 for extraction (effort `medium`) and tailoring (effort `high`), set in config and overridable from `.env`. A model test (`npm run eval`) compares settings on real postings before first use; the owner runs it.

**Order of work (cut from the bottom)**
- **Must (v1):**
  1. Foundation (guardrails, scaffold, compose, migrations, made-up example data).
  2. The master and contact file formats and checks.
  3. Intake, with each posting's gaps.
  4. Tailoring, with the verifier and its tests before the model call.
  5. Review and approval.
  6. Export, with checks after export and locked versions.
  7. Tracking.
  8. The Gaps page.
  9. Backups and a tested restore.
  10. The model test.
- **Should (v1.1):** a bookmarklet for capturing postings, structured intake from public job-board data, a brag log, calendar export, API docs, CI.
- **Could:** cover letters through the same verifier, an answer bank, reading replies from email, interview prep packs, and more.
- **Out of scope:** auto-apply, scraping sites behind a login, an ATS "match score", accounts, public hosting.

## 2026-12-17: setup and outside checks (first session, steps 1–5)

**Set out to:** start the project and check the outside pieces before building anything else. Those are the Anthropic API call with the real schema and effort, the test database, and the DOCX-to-PDF converter.

**Asked for:**
- the `feature/setup` branch off `develop`;
- `CLAUDE.md`, `LOG.md` and `.env.example`;
- the `npm run check:api` script, `compose.yaml` with `db-test`, the converter image and a made-up DOCX to convert;
- a minimal `package.json`.

Then stop until both checks pass, before the scaffold.

**Decided:**
- **Dependencies:** `@anthropic-ai/sdk` 1.17.0, `zod` 4.6.7 and `docx` 9.16.2, at exact versions. npm's 14-day minimum age chose these over newer releases. TypeScript and vitest come with the scaffold.
- **The extraction schema** (`src/extract/schema.ts`):
  - It is written once, in zod. The SDK's `zodOutputFormat` turns it into the JSON schema sent with structured outputs, and the same zod schema checks the reply.
  - Every object is strict, and every value is `{ value, quote }`. Every field is a list, and one the posting doesn't state is an empty list. A field with a single value holds one entry at most: the first one the posting states. Pay may leave out the currency or the period when the posting does.
  - The first version used `null` for a missing value. The API refused it as too large to compile, so the 11 "this or null" fields became lists and repeated shapes are now shared.
  - Requirement terms are grouped by alternatives (`termGroups`), so "AWS, GCP or Azure" is one group that any one of them meets.
- **The Anthropic client** is one module (`src/model/client.ts`):
  - The key comes only from `CALLBACK_ANTHROPIC_API_KEY`, and the host is fixed.
  - Every request goes through a guarded `fetch`. It refuses any request to another host, or with any credential but that key; the SDK would otherwise merge one in from `ANTHROPIC_CUSTOM_HEADERS`. It never follows a redirect.
  - It makes at most one retry and has a timeout on every attempt.
  - The SDK's logging and tracing are off. Errors are summarised by class, status, the API's error type and request ID, with the key scrubbed and no content from the request or the reply. Only `check:api`, which sends a made-up posting, also shows the API's message.
- **The extraction request** (`src/extract/request.ts`) puts the posting between tags that are random for every request, and never changes the posting's text. It also gives today's date, used only for a deadline or date posted that has no year.
- **`check:api`** calls `messages.create` and runs the zod check itself, so the stop reason and token usage print even when a reply fails the schema. It prints field names and their status (filled, empty, or a count), never values.
- **`compose.yaml`:**
  - `db` keeps its data in an external volume, and only its password comes from `.env`. It has its own profile, so it starts only when named (`docker compose up -d db`), never with a plain `docker compose up`.
  - `db-test` keeps its data in memory (tmpfs) and is published on `127.0.0.1:5433`.
  - The `converter` image is built by Compose but never started by it.
  - PostgreSQL is 18.7, pinned by digest. Data is mounted at `/var/lib/postgresql`, which is where Postgres 18 expects it.
- **The converter:**
  - The image is Debian trixie-slim, pinned by digest, with LibreOffice Writer (no GUI), poppler-utils, and the Carlito and Liberation fonts, running as a non-root user.
  - Each step runs in its own container with no network, a read-only root, all capabilities dropped and resource limits. Only a fresh temp folder is mounted, and it is deleted afterwards. Arguments are fixed and there is no shell.
  - `docker` is run by its absolute path, found in the PATH's absolute folders only.
- **The made-up DOCX** is built by the `docx` package on every run, since documents are never committed.
- **Guardrails:** `.claude/settings.json` now also denies `npm run check:api` and `node --env-file` to Claude Code, so only the owner runs anything that loads the key.

**Results:**
- `npm run check:converter` passes: one page, Calibri laid out with Carlito, and every line of the made-up resume in the PDF text with nothing else. The conversion takes about 1.3 s.
- `docker compose up -d --wait db-test` comes up healthy with PostgreSQL 18.7 on `127.0.0.1:5433`.
- `npm run check:api`, run by the owner, passes on Claude Sonnet 5.5 at effort `medium`: stop reason `end_turn`, schema check passed, 13 fields returned, 4,927 input and 1,328 output tokens, 12.5 s. The first run was refused because the schema was too large to compile, which led to the list-based schema above.
- One independent security review: nothing High or Medium. Its three smaller points led to the guarded `fetch`, the absolute `docker` path and the new deny rules.
- The owner's walk through the diff (2026-12-18) led to refusing redirects, content-free error summaries, the `db` profile and the random posting tags. A second independent security review, after those changes, found nothing High or Medium.
- An independent code review of the extraction schema, prompt and client found nothing High. Its points on dates without a year, pay, quotes, locations and levels are in the schema and prompt above.

**Dropped or deferred:**
- The API's refusal fallback (`fallbacks`) is left out of `check:api`, so the check shows the configured model answering. It will be decided for the real intake call.
- Tests for these pieces come with the scaffold (step 6).
