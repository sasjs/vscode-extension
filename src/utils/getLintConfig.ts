import * as path from 'path'
import * as os from 'os'
import { workspace, Uri } from 'vscode'
import {
  LintConfig,
  DefaultLintConfiguration,
  lintSchemaUrl
} from '@sasjs/lint'
import { readFile } from './file'
import { configFileExists } from './configFileExists'

const configRoots = new WeakMap<LintConfig, string>()

/**
 * The nearest `.sasjslint` above the document, then the home and editor settings.
 * A malformed or unreadable selected configuration must stop the operation.
 */
export const getLintConfig = async (filePath?: string): Promise<LintConfig> => {
  const uri = filePath ? Uri.file(filePath) : undefined
  const workspaceRoot = uri ? workspace.getWorkspaceFolder(uri)?.uri.fsPath : undefined
  let directory = filePath ? path.dirname(filePath) : process.projectDir
  let lintConfigPath: string | undefined

  while (true) {
    const candidate = path.join(directory, '.sasjslint')
    if (await configFileExists(candidate)) {
      lintConfigPath = candidate
      break
    }
    const parent = path.dirname(directory)
    if (parent === directory) {
      break
    }
    directory = parent
  }

  const homeConfigPath = path.join(os.homedir(), '.sasjslint')
  if (!lintConfigPath && await configFileExists(homeConfigPath)) {
    lintConfigPath = homeConfigPath
  }

  if (!lintConfigPath) {
    let config = DefaultLintConfiguration

    const extConfig = workspace.getConfiguration('sasjs-for-vscode', uri)
    const lintConfig = extConfig.get('lintConfig') as Object | undefined

    if (lintConfig && Object.keys(lintConfig).length) {
      config = { ...config, ...lintConfig }
    }

    const result = new LintConfig(config)
    configRoots.set(result, workspaceRoot || (filePath ? path.dirname(filePath) : process.projectDir))
    return result
  }

  const result = new LintConfig(
    parseLintConfig(await readFile(lintConfigPath), lintConfigPath)
  )
  // A home fallback for a file elsewhere must not anchor its ignores to home.
  const selectedRoot = path.dirname(lintConfigPath)
  const relative = filePath && path.relative(selectedRoot, filePath)
  const isHomeFallback = lintConfigPath === homeConfigPath && workspaceRoot && workspaceRoot !== os.homedir()
  configRoots.set(result, isHomeFallback
    ? workspaceRoot
    : relative && (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`))
      ? (workspaceRoot || path.dirname(filePath!))
      : selectedRoot)
  return result
}

export const getWorkspaceIgnoreRoot = (filePath: string, fallback: string): string =>
  workspace.getWorkspaceFolder(Uri.file(filePath))?.uri.fsPath || fallback

/** The directory from which the selected configuration's ignore rules apply. */
export const getLintConfigRoot = (config: LintConfig): string =>
  configRoots.get(config) || process.projectDir

/**
 * Parses a `.sasjslint`, naming the file and the reason when it is not JSON.
 *
 * The editor carries its own copy of the message rather than importing
 * `parseLintConfig`, but the schema address in it is the linter's own export: an
 * editor resolves a schema's references, and `cli.sasjs.io` only `$ref`s the raw
 * document on another host, which is reported as untrusted and leaves the
 * setting without a description.
 */
const parseLintConfig = (content: string, filePath: string) => {
  try {
    return JSON.parse(content)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)

    throw new Error(
      `${filePath} is not valid JSON (${reason}).\n` +
        'The file is read as strict JSON, so it cannot carry comments. ' +
        'Every setting, its type and its default are documented in the schema: ' +
        lintSchemaUrl
    )
  }
}
