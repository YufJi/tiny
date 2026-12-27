#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const extraArgs = process.argv.slice(2)
execFileSync(
  'pnpm',
  ['--filter', '@tiny-devkit/desktop-skyline-embedder', 'build', ...(extraArgs.length ? ['--', ...extraArgs] : [])],
  { stdio: 'inherit', cwd: root },
)
