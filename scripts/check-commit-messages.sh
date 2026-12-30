#!/bin/sh
# Fails if a commit message has a co-author line or names an AI vendor.
#   check-commit-messages.sh --file <path>    one message (used by the commit-msg hook)
#   check-commit-messages.sh --history <ref>  every commit reachable from ref (used by CI)
# Each word has one letter in brackets, so this file does not match its own check.
set -eu
banned='[c]o-authored-by|[c]laude|[a]nthropic|[o]penai'

case "${1:-}" in
  --file)
    # Skip git's comment lines and the diff shown by "git commit -v".
    if sed '/^# -* >8 -*$/,$d; /^#/d' "$2" | grep -niE "$banned"; then
      echo "Commit refused: remove the lines above from the message." >&2
      exit 1
    fi ;;
  --history)
    git rev-parse --quiet --verify "$2^{commit}" >/dev/null || { echo "unknown commit: $2" >&2; exit 2; }
    bad=$(git log -i -E --grep="$banned" --format='%h %s' "$2")
    if [ -n "$bad" ]; then
      echo "These commit messages name a co-author or an AI vendor:" >&2
      echo "$bad" >&2
      exit 1
    fi
    echo "Checked $(git rev-list --count "$2") commit messages: none has a co-author line or names an AI vendor." ;;
  *) echo "usage: $0 --file <path> | --history <ref>" >&2; exit 2 ;;
esac
