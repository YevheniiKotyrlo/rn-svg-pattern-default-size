#!/bin/sh
# Installs esbuild, React and React DOM, then runs repro.mjs: exit 1 while the defect shows, 0 once fixed, 2 when a step fails.
npm install --no-audit --no-fund >/dev/null || exit 2
node repro.mjs "$@"
