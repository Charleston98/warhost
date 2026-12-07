`deploy.yml` is the GitHub Actions workflow for this repo. It runs the tests and build on every push, and deploys `main` to GitHub Pages.

It's kept here because the GitHub CLI login that pushes this repo can't add workflows yet. To turn it on:

```bash
gh auth refresh -s workflow
mkdir -p .github/workflows && git mv ci/deploy.yml .github/workflows/deploy.yml
gh api -X POST repos/Charleston98/warhost/pages -f build_type=workflow   # or switch Pages source to "GitHub Actions" in Settings
```
