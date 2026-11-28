#!/usr/bin/env bash
# Writes the placeholder page served at /evidence/latest/ when no CE report is available.
# Used by pages.yml (fallback when no report from main can be downloaded) and by the
# ce.yml site job, so that `vite preview` serves the footer link target (issue #64).
# Usage: bash apps/site/scripts/write-evidence-placeholder.sh <dest-dir>
set -euo pipefail

dest="${1:?usage: write-evidence-placeholder.sh <dest-dir>}"
mkdir -p "$dest"
printf '%s\n' '<!doctype html><meta charset="utf-8"><title>Latest CE report</title><p>No CE report from main is available yet.</p>' > "$dest/index.html"
