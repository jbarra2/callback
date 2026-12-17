# Git hooks

Turn them on once per clone: `git config core.hooksPath .githooks`

- `commit-msg` refuses AI attribution in a commit message, and the markers that make GitHub skip CI for a commit (`[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]`, `[actions skip]`, and a `skip-checks: true` trailer).
- `pre-commit` refuses:
  - **staged paths that must never be committed** (the rules are in `never-commit.awk`):
    - `private/`, `secrets/`, `data/` and `backups/` folders, and `callback-data` anywhere in a path;
    - documents (`*.pdf`, `*.doc`, `*.docx`, `*.odt`, `*.rtf`), dumps (`*.dump`, `*.sql.gz`) and `*.ics`;
    - the real master and contact files (`master*.yaml` and `contact*.yaml`, except `*.example.yaml`);
    - database files, `.env` and key files, `*.local.*`, and the top-level `PLAN.md`;
  - **a path with a control character** (such as a newline) in its name;
  - **staged files that hold one of my personal details** (`personal-scan.sh`).

  Then it scans the staged changes with gitleaks. `pre-merge-commit` runs it before `git merge` records a merge.
- `personal-scan.sh` reads my details (email, phone and the like) from `.githooks/personal.local.txt`, one per line. Blank lines and `#` lines are skipped, and lines shorter than 4 characters are skipped. That file stays on my machine: `*.local.*` is never committed.
  - The scan ignores letter case and skips binary files. It reports path and line only, never the detail itself.
  - Without the file, it warns and lets the commit through.
- `pre-push` runs the same path, personal-detail and message checks on every outgoing commit, on any branch, and scans those commits with gitleaks. A push to `main` also needs a good signature on every first-parent commit after the commit named in `signed-baseline`. Until signing is set up, `signed-baseline` is empty and that check only warns.
- Without gitleaks installed, both scans print a warning instead of running.
- `sh .githooks/test.sh` tests all of them in throwaway repositories. Its personal details are made up, and it never reads `personal.local.txt`.

Stage the hooks as executable, so they also run on Linux (CI, Nightshift):
`git add --chmod=+x .githooks/commit-msg .githooks/pre-commit .githooks/pre-merge-commit .githooks/pre-push .githooks/personal-scan.sh .githooks/test.sh`
