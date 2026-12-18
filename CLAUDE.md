# Callback

A local web app for one person's job search. It runs on the owner's Windows machine and does four things:

1. **Posting intake.** The owner pastes a job posting. A model pulls out the company, role, location, work mode, stack, requirements (required or preferred), pay and deadline, each with the exact quote it came from. Code checks every quote against the posting, validates the result with zod, removes duplicates and stores it in Postgres with the full posting text.
2. **A tailored resume for each application,** built from the owner's master resume. Tailoring may only select, reorder, emphasize and reword what the master says. Code checks every line. The owner approves a side-by-side diff before it's used, and the approved resume is exported to DOCX and PDF and saved with that application.
3. **Application tracking:** saved, applied, interview, offer, rejected, with follow-up dates and a "Today" home page.
4. **Gaps:** what each posting asks for that the master doesn't show, and those gaps ranked across postings.

`PLAN.md` is the owner's private brief, with the full design. It is not tracked and is never committed. `LOG.md` is the tracked log of plans and changes.

## Rules that don't change

1. **Never invent anything.** A tailored resume holds only facts from the master resume: no new skills, titles, employers, dates, numbers or scope. Code enforces it (the verifier in `src/verify/`), not only the prompt. A line that fails a check falls back to the master's wording and is flagged. **Gaps are shown, never filled in:** a skill the master lacks appears on a resume only after the owner adds it to `master.yaml`.
2. **The owner approves every tailored resume before it's used.** Nothing is exported before approval. An approved version never changes; any change makes a new draft that needs approving again.
3. **Private data stays on the owner's machine, outside the repo.**
   - Everything personal is in the data folder (`CALLBACK_DATA_DIR`, a `callback-data` folder outside the repo): the master resume, contact details, generated resumes, and the model test set and its results. The real database is in the Docker volume `callback-pgdata`.
   - Claude Code never reads or edits the data folder, never runs a command that names it or the volume, and never touches the real database. It never sees the master resume, contact details, real postings or applications.
   - Tests and examples use a **made-up person**, made-up experience and made-up postings.
   - The owner runs everything that uses real data or the API key (`npm start`, `npm run eval`, `npm run backup`, `npm run backup:verify`, `npm run check:api`) and reports what they see.
4. **Contact details never go to the model.** They live in `contact.yaml`, apart from the master. Only the renderer reads it, and a test proves no contact value ends up in a prompt.
5. **Secrets stay in `.env`.** It is git-ignored, refused by the hooks, and Claude Code doesn't read it. The key's variable is `CALLBACK_ANTHROPIC_API_KEY`, never `ANTHROPIC_API_KEY`. Keys are never sent to the browser, logged or shown in an error. `.env.example` lists the names only.
6. **Logs carry no content:** no posting text, resume text, contact details, model output or prompts in logs or error messages. Log IDs, counts, statuses, token usage and timing.
7. **Local only.**
   - The server listens on `127.0.0.1` only, and every port in `compose.yaml` is published on `127.0.0.1`.
   - The server checks the `Host` header (`127.0.0.1:<port>` or `localhost:<port>`), sends no CORS headers, and requires a JSON body plus an `X-Callback: 1` header on every request that changes anything.
   - Pages get a strict Content-Security-Policy (`default-src 'self'`, no inline script).
8. **Validate everything that comes in.** zod checks every request, every model response, `master.yaml`, `contact.yaml` and the config. Reject anything unexpected; never save a half-checked result.
9. **Posting text is untrusted.** The page renders it with `textContent`, never `innerHTML`. In prompts it is marked as data, the model has no tools, and the verifier stops anything a posting tries to slip into a resume.
10. **The model failing never stops an application.** If extraction fails, the posting text is still saved for entry by hand. If tailoring fails, a no-model fallback ranks the master's bullets without rewording. Every model call has a timeout and at most one retry.
11. **No other outside calls.** In v1 the only outside service is the Anthropic API: no scraping, no signing in to job sites, no auto-apply, nothing sent to employers. Tests refuse every host but `127.0.0.1`.
12. **Don't lose data.** Nightly backups to a second drive, a tested restore, and saved resume files checked against their SHA-256 when opened.
13. **Paths are built from IDs.** No file path comes from user input or posting text. Folder names that include a company name are cleaned first (letters, digits and `-` only, length-limited, never a Windows reserved name).

## Workflow

**Branches and commits**
- `main` is the source of truth. `develop` is where tested work rests before release. Feature branches (`feature/<topic>`) come off `develop`.
- **The owner makes every commit and every push.** Claude Code stages the files that belong in a commit, by name, and suggests a one-line message. It never commits, pushes, merges or opens a pull request.
- Commit messages carry no `Co-Authored-By`, no "Generated with Claude Code", no session links and no mention of Claude.
- Claude Code never commits to, merges into, rebases, moves or switches to `main`. Releases are the owner's: a signed `--no-ff` merge of `develop` into `main`.
- Never skip or switch off the git hooks.
- Commit often, so a working state is always easy to roll back to.

**Enforced mechanically.** These guardrails are in the repo. Don't change them without asking the owner.
- **`.claude/settings.json`**
  - Denies: reading `.env` and other secrets; reading or editing `callback-data`, `data/`, `backups/`, dump files and `.githooks/personal.local.txt`; any command that names `callback-data` or `callback-pgdata`; `npm start`, `npm run eval`, `npm run backup*` and `npm run check:api`; `node --env-file`, which would load `.env`; `docker exec`, `docker cp`, `docker volume rm` and `prune`, `docker system prune`, `docker compose down -v`; `psql`, `pg_dump`, `pg_dumpall` and `pg_restore`; `git push`, skipping hooks, changing `core.hooksPath`, switching to `main`, `git add -f` and `git clean`.
  - Asks before: reading `*.pdf`, `*.docx` or `*.doc`; `docker run` and `docker compose run`; `npm install` and `npx`; editing `.npmrc`, `compose.yaml`, `docker/`, `.claude/`, `.githooks/`, `.gitignore` or `.gitattributes`.
- **`.githooks/`** (details in `.githooks/README.md`)
  - `pre-commit` refuses paths that must never be committed (the private data folder, documents, dumps, the real master and contact files, `.env` and key files, `*.local.*`, the top-level `PLAN.md`), paths with a control character, and files holding the owner's personal details, then scans the staged changes with gitleaks. `pre-merge-commit` runs it on merges.
  - `commit-msg` refuses AI attribution and skip-CI markers.
  - `pre-push` repeats those checks on every outgoing commit, and needs signed commits on `main` once signing is set up.
  - `sh .githooks/test.sh` tests them. Run it after any change to the hooks or their rules.
- **`.gitignore` and `.gitattributes`** ignore the private data and mark documents and dumps as binary.
- **`.npmrc`:** skip versions published less than 14 days ago, never run dependencies' install scripts, registry packages only, exact versions, `engine-strict`.

**Working rules**
- Security and stability come first. Ask before adding any dependency not in the stack list in `PLAN.md` (section 6).
- Verify before calling anything done: run the checks below (`npm run verify` once it exists), then the owner tries it with real data and reports back.
- When Claude Code runs `docker compose`, it passes `--env-file` pointing to an empty file, so Compose doesn't read `.env`.
- `LOG.md` and every other tracked file stay free of personal details: no companies from the owner's search, no postings, no resume text, no contact details, no keys, no local paths.
- After each working session, add an entry to `LOG.md`: what the owner set out to do, what they asked for, what was decided and what was dropped.

## Code

- Node 24 runs the TypeScript files directly. There is no build step; `tsc` will only type-check.
- Imports keep their `.ts` extension, and types are imported with `import type`. Only syntax Node can strip is allowed: no enums, namespaces or parameter properties.
- zod 4 for every check, with strict objects, so an unknown key is refused rather than dropped. The JSON schemas sent to the model come from the same zod schemas.
- Dates are stored as calendar dates in `America/Los_Angeles`. No result may depend on the machine's time zone.
- Layout so far:
  - `src/config/`: model settings;
  - `src/extract/`: the extraction schema and request;
  - `src/model/`: the one Anthropic client;
  - `src/export/`: the PDF converter;
  - `scripts/`: checks;
  - `examples/`: made-up data;
  - `docker/converter/`: the converter image.

## Run and test

- `npm install` installs the exact versions in `package-lock.json`. Install scripts never run.
- `npm run check:api` (**the owner runs it**: it uses the API key in `.env`) sends one extraction request for the made-up posting in `examples/postings/`. It prints the field names returned, the stop reason, token usage and time taken.
- `docker compose build converter`, then `npm run check:converter`, converts a made-up resume from DOCX to PDF and checks its page count, fonts and text. The DOCX is built fresh each run, since documents are never committed.
- `docker compose up -d --wait db-test` starts the throwaway test database on `127.0.0.1:5433`, kept in memory. `docker compose stop db-test` stops it, and its data goes with it.
- `sh .githooks/test.sh` tests the git hooks.
- Coming with the scaffold: `npm run verify` (type-check and tests), `npm test` (vitest) and `npm run dev` (made-up data and the test database only).
