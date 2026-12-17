#!/bin/sh
# personal-scan.sh: looks for my personal details in what is about to be
# committed or pushed: in file contents and in path names.
#
# The details are read from .githooks/personal.local.txt at the top of the
# repository: one per line, such as my email address and phone number. Blank
# lines and lines starting with # are skipped, spaces around a line are
# trimmed, and lines shorter than 4 characters are skipped (they would match
# almost anything). That file is never committed (*.local.*). Matching ignores
# letter case.
#
#   personal-scan.sh staged                  the staged version of each staged file
#   personal-scan.sh commit <sha> <list>     each file in <list> as it is in <sha>
#
# <list> holds paths separated by NUL bytes, as git's -z output gives them.
# Deleted files are not listed, so a file committed by mistake can be removed.
# Binary files (any with a NUL byte) are skipped. Each match is printed as
# "<path>:<line>" (or "<path> (its name)"), never the matching text.
#
# Matching is done in awk, not grep: Git for Windows' grep aborts on a
# case-insensitive search with a pattern file (grep -i -F -f).
#
# Exit status: 0 when nothing matched (or there is nothing to look for, with a
# warning), 1 when something matched, 2 when it could not check.

mode=${1-}
top=$(git rev-parse --show-toplevel) || exit 2
source_file="$top/.githooks/personal.local.txt"

if [ ! -f "$source_file" ]; then
  echo "personal-scan: warning: .githooks/personal.local.txt is missing, so nothing was checked for personal details." >&2
  exit 0
fi

tmp=$(mktemp -d) || exit 2
trap 'rm -rf "$tmp"' EXIT
trap 'exit 2' HUP INT TERM

if ! tr -d '\r' <"$source_file" |
  sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' |
  LC_ALL=C awk 'length($0) >= 4 && substr($0, 1, 1) != "#"' >"$tmp/patterns"; then
  echo "personal-scan: could not read .githooks/personal.local.txt." >&2
  exit 2
fi
if [ ! -s "$tmp/patterns" ]; then
  echo "personal-scan: warning: .githooks/personal.local.txt has no details to look for (each needs 4 or more characters), so nothing was checked." >&2
  exit 0
fi

case $mode in
  staged)
    if ! git diff --cached --name-only --no-renames --diff-filter=d -z >"$tmp/list"; then
      echo "personal-scan: could not list the staged files." >&2
      exit 2
    fi
    ;;
  commit)
    sha=${2-}
    if [ -z "$sha" ] || [ ! -f "${3-}" ]; then
      echo "personal-scan: usage: personal-scan.sh commit <sha> <list>" >&2
      exit 2
    fi
    cp -- "$3" "$tmp/list" || exit 2
    ;;
  *)
    echo "personal-scan: usage: personal-scan.sh staged | commit <sha> <list>" >&2
    exit 2
    ;;
esac

# matching_lines <file>: prints the number of each line of <file> (- for
# standard input) that holds any detail, ignoring ASCII letter case.
matching_lines() {
  LC_ALL=C awk '
    NR == FNR { p[++n] = tolower($0); next }
    {
      line = tolower($0)
      for (i = 1; i <= n; i++) if (index(line, p[i])) { print FNR; break }
    }' "$tmp/patterns" "$1"
}

: >"$tmp/hits"
: >"$tmp/errors"
tr '\000' '\n' <"$tmp/list" | while IFS= read -r path; do
  [ -n "$path" ] || continue
  if ! named=$(printf '%s\n' "$path" | matching_lines -); then
    printf '%s\n' "$path" >>"$tmp/errors"
    continue
  fi
  if [ -n "$named" ]; then
    printf '  %s (its name)\n' "$path" >>"$tmp/hits"
  fi
  if [ "$mode" = staged ]; then
    spec=":$path"
  else
    spec="$sha:$path"
  fi
  # Gitlinks (submodules) have no blob to read.
  if [ "$(git cat-file -t "$spec" 2>/dev/null)" != blob ]; then
    continue
  fi
  if ! git cat-file blob "$spec" >"$tmp/blob" 2>/dev/null; then
    printf '%s\n' "$path" >>"$tmp/errors"
    continue
  fi
  # Skip binary files: any NUL byte makes the sizes differ.
  size=$(wc -c <"$tmp/blob" | tr -d ' ')
  text=$(tr -d '\000' <"$tmp/blob" | wc -c | tr -d ' ')
  if [ "$size" != "$text" ]; then
    continue
  fi
  if ! matching_lines "$tmp/blob" >"$tmp/found"; then
    printf '%s\n' "$path" >>"$tmp/errors"
    continue
  fi
  while IFS= read -r line; do
    printf '  %s:%s\n' "$path" "$line"
  done <"$tmp/found" >>"$tmp/hits"
done

if [ -s "$tmp/errors" ]; then
  echo "personal-scan: could not check these files:" >&2
  sed 's/^/  /' "$tmp/errors" >&2
  exit 2
fi
if [ -s "$tmp/hits" ]; then
  echo "personal-scan: these files hold a personal detail from .githooks/personal.local.txt (path and line only):" >&2
  cat "$tmp/hits" >&2
  exit 1
fi
exit 0
