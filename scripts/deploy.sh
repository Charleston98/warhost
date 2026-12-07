#!/usr/bin/env bash
# Test, build and publish dist/ to the gh-pages branch (served by GitHub Pages).
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "$(git rev-parse --abbrev-ref HEAD)" != "main" ]; then
  echo "Deploy from main only (merge dev into main first)." >&2
  exit 1
fi
npm test
npm run test:ai
npm run build
remote=$(git remote get-url origin)
stamp=$(git rev-parse --short HEAD)
cd dist
rm -rf .git
git init -q -b gh-pages
git add -A
git commit -q -m "Deploy ${stamp}"
git push -q -f "$remote" gh-pages
rm -rf .git
echo "Deployed ${stamp} to https://charleston98.github.io/warhost/"
