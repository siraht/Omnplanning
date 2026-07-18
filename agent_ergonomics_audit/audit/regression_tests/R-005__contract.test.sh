#!/usr/bin/env bash
set -euo pipefail
cd "/home/travis/Projects/Omnplanning_wplanbranch"
npx vitest run tests/cliDiscovery.test.ts tests/cliWorkspace.test.ts tests/cliErrors.test.ts tests/cliProcess.test.ts
