import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test } from 'vitest'
import { runCli } from '../src/cli'

const testsRoot = path.dirname(fileURLToPath(import.meta.url))
const fixtureDir = path.join(testsRoot, 'fixtures/mini')
const outputDirs: string[] = []

afterEach(async () => {
  for (const dir of outputDirs.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

function capture() {
  const stdout: string[] = []
  const stderr: string[] = []
  return {
    stdout,
    stderr,
    io: {
      stdout: (line: string) => stdout.push(line),
      stderr: (line: string) => stderr.push(line),
    },
  }
}

describe('runCli', () => {
  test('prints help without touching the compiler', async () => {
    const { stdout, stderr, io } = capture()
    expect(await runCli([], io)).toBe(0)
    expect(stdout.join('\n')).toContain('tiny build')
    expect(stdout.join('\n')).toContain('tiny dev')
    expect(stderr).toEqual([])
  })

  test('builds a project into the requested output directory', async () => {
    const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tiny-cli-'))
    outputDirs.push(outputDir)
    const { stdout, stderr, io } = capture()
    expect(await runCli(['build', fixtureDir, '--out', outputDir], io)).toBe(0)
    expect(stderr).toEqual([])
    expect(stdout.join('\n')).toContain('Built 1 page(s)')
    const manifest = JSON.parse(await fs.readFile(path.join(outputDir, 'manifest.json'), 'utf8'))
    expect(manifest.schemaVersion).toBe(2)
  })

  test('rejects an unknown command and option', async () => {
    const { stderr, io } = capture()
    expect(await runCli(['wat'], io)).toBe(1)
    expect(stderr.join('\n')).toContain('Unknown command')

    const second = capture()
    expect(await runCli(['build', '--bogus'], second.io)).toBe(1)
    expect(second.stderr.join('\n')).toContain('unknown option: --bogus')
  })

  test('rejects an invalid dev port before starting a server', async () => {
    const { stderr, io } = capture()
    expect(await runCli(['dev', '--port', 'nope'], io)).toBe(1)
    expect(stderr.join('\n')).toContain('invalid port')
  })
})
