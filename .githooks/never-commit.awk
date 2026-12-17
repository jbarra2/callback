# never-commit.awk: reads one path per line and prints each path that must
# never be committed. pre-commit runs it on the staged paths, and pre-push on
# the paths in every outgoing commit.
#
# It mirrors the "never commit" groups in .gitignore, checked on every part of
# the path and in any letter case:
#   - a private/, secrets/, data/ or backups/ folder;
#   - callback-data anywhere in the path (the folder outside the repo that holds
#     my resume, contact details, postings and applications);
#   - documents: *.pdf, *.doc, *.docx, *.odt, *.rtf (generated resumes, or my
#     own resume);
#   - database dumps and exports: *.dump, *.sql.gz, *.ics;
#   - master*.yaml and contact*.yaml (or .yml), except *.example.yaml (or .yml):
#     the real master resume and contact file never come into the repo, only
#     the made-up person's examples;
#   - database files anywhere: *.db, *.sqlite, *.sqlite3, and their -wal,
#     -shm and -journal companions;
#   - .env, and any *.env;
#   - .env.<anything>, except .env.example;
#   - key and certificate files: *.pem, *.key, id_rsa*, id_ecdsa*, id_ed25519*;
#   - *.local.* (for example settings.local.json, CLAUDE.local.md or
#     .githooks/personal.local.txt);
#   - PLAN.md at the top of the repo (the private brief, kept out of git).
{
    bad = 0
    n = split($0, part, "/")
    for (i = 1; i <= n; i++) {
        c = tolower(part[i])
        if (i < n && (c == "private" || c == "secrets" || c == "data" || c == "backups")) bad = 1
        if (c == "callback-data") bad = 1
        if (c ~ /\.env$/) bad = 1
        if (c ~ /^\.env\./ && c != ".env.example") bad = 1
        if (c ~ /\.(pem|key)$/) bad = 1
        if (c ~ /^id_(rsa|ecdsa|ed25519)/) bad = 1
        if (c ~ /\.local\./) bad = 1
    }
    last = tolower(part[n])
    if (n == 1 && last == "plan.md") bad = 1
    if (last ~ /\.(db|sqlite|sqlite3)(-(wal|shm|journal))?$/) bad = 1
    if (last ~ /\.(pdf|doc|docx|odt|rtf|dump|ics)$/) bad = 1
    if (last ~ /\.sql\.gz$/) bad = 1
    if (last ~ /^(master|contact).*\.ya?ml$/ && last !~ /\.example\.ya?ml$/) bad = 1
    if (bad) print
}
