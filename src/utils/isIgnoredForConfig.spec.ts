import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { LintConfig } from '@sasjs/lint'
import { isIgnoredForConfig } from './isIgnoredForConfig'

it('preserves workspace ignore rules when a nested config is selected', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-workspace-ignore-'))
  const nested = path.join(root, 'generated')
  fs.mkdirSync(nested)
  fs.writeFileSync(path.join(root, '.gitignore'), '/generated/\n')
  try {
    expect(await isIgnoredForConfig(path.join(nested, 'file.sas'), new LintConfig(), nested, root)).toBe(true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

it('allows explicit config negation of a workspace ignore rule', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-ignore-negation-'))
  const nested = path.join(root, 'nested')
  fs.mkdirSync(nested)
  fs.writeFileSync(path.join(root, '.gitignore'), '*.sas\n')
  try {
    const config = new LintConfig({ ignoreList: ['!keep.sas'] })
    expect(await isIgnoredForConfig(path.join(nested, 'keep.sas'), config, nested, root)).toBe(false)
    expect(await isIgnoredForConfig(path.join(nested, 'other.sas'), config, nested, root)).toBe(true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

it('does not allow a nested negation to revive a file in an ignored directory', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-ignored-dir-'))
  const nested = path.join(root, 'generated')
  fs.mkdirSync(nested)
  fs.writeFileSync(path.join(root, '.gitignore'), '/generated/\n')
  try {
    const config = new LintConfig({ ignoreList: ['!file.sas'] })
    expect(await isIgnoredForConfig(path.join(nested, 'file.sas'), config, nested, root)).toBe(true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

it('honours a project .gitignore above the opened workspace', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-ancestor-ignore-'))
  const workspaceRoot = path.join(root, 'workspace')
  const nested = path.join(workspaceRoot, 'generated')
  fs.mkdirSync(nested, { recursive: true })
  fs.writeFileSync(path.join(root, '.sasjslint'), '{}')
  fs.writeFileSync(path.join(root, '.gitignore'), '/workspace/generated/\n')
  try {
    expect(await isIgnoredForConfig(path.join(nested, 'file.sas'), new LintConfig(), nested, workspaceRoot)).toBe(true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

it('allows selected config to unignore a file ignored by an ancestor project', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-ancestor-negation-'))
  const ws = path.join(root, 'workspace')
  const nested = path.join(ws, 'nested')
  fs.mkdirSync(nested, { recursive: true })
  fs.writeFileSync(path.join(root, '.sasjslint'), '{}')
  fs.writeFileSync(path.join(root, '.gitignore'), '*.sas\n')
  try {
    expect(await isIgnoredForConfig(path.join(nested, 'keep.sas'), new LintConfig({ ignoreList: ['!keep.sas'] }), nested, ws)).toBe(false)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

it('allows workspace gitignore to unignore a file ignored by a parent config directory', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-workspace-negation-'))
  const ws = path.join(root, 'workspace')
  fs.mkdirSync(ws)
  fs.writeFileSync(path.join(root, '.gitignore'), '*.sas\n')
  fs.writeFileSync(path.join(ws, '.gitignore'), '!keep.sas\n')
  try {
    expect(await isIgnoredForConfig(path.join(ws, 'keep.sas'), new LintConfig(), root, ws)).toBe(false)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

it('applies explicit config ignoreList after workspace gitignore', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-priority-'))
  const ws = path.join(root, 'workspace')
  fs.mkdirSync(ws)
  fs.writeFileSync(path.join(ws, '.gitignore'), '*.sas\n!excluded.sas\n')
  try {
    const config = new LintConfig({ ignoreList: ['/workspace/excluded.sas', '!/workspace/keep.sas'] })
    expect(await isIgnoredForConfig(path.join(ws, 'excluded.sas'), config, root, ws)).toBe(true)
    expect(await isIgnoredForConfig(path.join(ws, 'keep.sas'), config, root, ws)).toBe(false)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

it('does not discover a config above the selected ancestor config', async () => {
  const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-boundary-'))
  const root = path.join(outer, 'project')
  const ws = path.join(root, 'workspace')
  fs.mkdirSync(ws, { recursive: true })
  fs.writeFileSync(path.join(outer, '.sasjslint'), '{}')
  fs.writeFileSync(path.join(outer, '.gitignore'), '*.sas\n')
  fs.writeFileSync(path.join(root, '.sasjslint'), '{}')
  try {
    expect(await isIgnoredForConfig(path.join(ws, 'keep.sas'), new LintConfig(), root, ws)).toBe(false)
  } finally { fs.rmSync(outer, { recursive: true, force: true }) }
})

it('finds a SASjs project above the workspace without a lint config', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-project-ignore-'))
  const ws = path.join(root, 'workspace')
  fs.mkdirSync(ws)
  fs.mkdirSync(path.join(root, 'sasjs'))
  fs.writeFileSync(path.join(root, 'sasjs', 'sasjsconfig.json'), '{}')
  fs.writeFileSync(path.join(root, '.gitignore'), '/workspace/generated/\n')
  try {
    expect(await isIgnoredForConfig(path.join(ws, 'generated', 'file.sas'), new LintConfig(), ws, ws)).toBe(true)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

it('allows config rules to re-include an ignored directory at the same root', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-reinclude-'))
  fs.writeFileSync(path.join(root, '.gitignore'), '/generated/\n')
  try {
    const config = new LintConfig({ ignoreList: ['!/generated/', '!/generated/keep.sas'] })
    expect(await isIgnoredForConfig(path.join(root, 'generated', 'keep.sas'), config, root, root)).toBe(false)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

it('stops at the workspace when it contains the selected config', async () => {
  const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-project-boundary-'))
  const root = path.join(outer, 'workspace')
  fs.mkdirSync(root)
  fs.writeFileSync(path.join(root, '.sasjslint'), '{}')
  fs.writeFileSync(path.join(outer, '.sasjslint'), '{}')
  fs.writeFileSync(path.join(outer, '.gitignore'), '*.sas\n')
  try {
    expect(await isIgnoredForConfig(path.join(root, 'keep.sas'), new LintConfig(), root, root)).toBe(false)
  } finally { fs.rmSync(outer, { recursive: true, force: true }) }
})

it('anchors ignoreList and .gitignore to the selected config directory', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sasjs-config-ignore-'))
  const nested = path.join(root, 'nested')
  fs.mkdirSync(nested)
  fs.writeFileSync(path.join(nested, '.gitignore'), '/git-only.sas\n')
  const config = new LintConfig({ ignoreList: ['/only.sas', '!git-only.sas'] })
  try {
    expect(await isIgnoredForConfig(path.join(nested, 'only.sas'), config, nested)).toBe(true)
    expect(await isIgnoredForConfig(path.join(nested, 'git-only.sas'), config, nested)).toBe(false)
    expect(await isIgnoredForConfig(path.join(nested, 'keep.sas'), config, nested)).toBe(false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
