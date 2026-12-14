#!/usr/bin/env bash
# Playwright owns the package list. Keep the runner's signed Ubuntu sources
# scoped to the dependency install and fetch the browser as the runner user.
set -euo pipefail
sources="$(bash tools/ci-ubuntu-sources.sh 24.04)"
config="$(mktemp "$RUNNER_TEMP/chromium-apt.XXXXXX")"
trap 'rm -f -- "$config"' EXIT
printf 'Dir::Etc::sourcelist "%s";\nDir::Etc::sourceparts "-";\nAPT::Update::Error-Mode "any";\n' "$sources" > "$config"
playwright="$(node -p "require.resolve('@playwright/test/cli')")"
sudo env "APT_CONFIG=$config" "$(command -v node)" "$playwright" install-deps chromium
pnpm exec playwright install --only-shell chromium
