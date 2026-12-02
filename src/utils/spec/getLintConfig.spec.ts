import * as os from 'os'
import * as path from 'path'
import { workspace } from 'vscode'
import { DefaultLintConfiguration, LintConfig, lintSchemaUrl } from '@sasjs/lint'
import * as fileModule from '../file'
import { getLintConfig } from '../getLintConfig'

jest.mock('vscode', () => ({
  Uri: { file: jest.fn((fsPath: string) => ({ fsPath })) },
  workspace: { getConfiguration: jest.fn(), getWorkspaceFolder: jest.fn() }
}))

jest.mock('../configFileExists', () => ({ configFileExists: jest.fn() }))

jest.mock('../file', () => ({ readFile: jest.fn() }))

const mockedReadFile = fileModule.readFile as jest.Mock
const mockedGetConfiguration = workspace.getConfiguration as jest.Mock
const mockedFileExists = require('../configFileExists').configFileExists as jest.Mock

const homeConfig = path.join(os.homedir(), '.sasjslint')
const projectConfig = path.join('/project', '.sasjslint')

// The manifest declares `lintConfig: {}` as the default, so the editor always
// hands back an object; `{}` here mirrors that rather than an absent setting.
const withExtensionSetting = (values: Record<string, unknown>) =>
  mockedGetConfiguration.mockReturnValue({
    get: (key: string) => values[key]
  })

beforeEach(() => {
  jest.clearAllMocks()
  process.projectDir = '/project'
  mockedFileExists.mockResolvedValue(false)
  mockedReadFile.mockRejectedValue(new Error('ENOENT'))
  withExtensionSetting({ lintConfig: {} })
})

describe('getLintConfig', () => {
  it('selects the closest config above the SAS document, not the workspace config', async () => {
    const document = path.join('/project', 'nested', 'deep', 'program.sas')
    const nearest = path.join('/project', 'nested', '.sasjslint')
    mockedFileExists.mockImplementation(async (filePath: string) =>
      filePath === nearest || filePath === projectConfig
    )
    mockedReadFile.mockImplementation(async (filePath: string) =>
      JSON.stringify({ indentationMultiple: filePath === nearest ? 7 : 4 })
    )

    const config = await getLintConfig(document)

    expect(config.indentationMultiple).toBe(7)
    expect(mockedReadFile).toHaveBeenCalledWith(nearest)
  })

  it('uses the nearest config for each file in a multi-root workspace', async () => {
    const first = path.join('/workspace-one', '.sasjslint')
    const second = path.join('/workspace-two', '.sasjslint')
    mockedFileExists.mockImplementation(async (filePath: string) =>
      filePath === first || filePath === second
    )
    mockedReadFile.mockImplementation(async (filePath: string) =>
      JSON.stringify({ indentationMultiple: filePath === first ? 2 : 4 })
    )

    expect((await getLintConfig(path.join('/workspace-one', 'a.sas'))).indentationMultiple).toBe(2)
    expect((await getLintConfig(path.join('/workspace-two', 'b.sas'))).indentationMultiple).toBe(4)
  })

  it('does not fall through a malformed closest config to an ancestor', async () => {
    const nearest = path.join('/project', 'nested', '.sasjslint')
    mockedFileExists.mockImplementation(async (filePath: string) =>
      filePath === nearest || filePath === projectConfig
    )
    mockedReadFile.mockResolvedValue('not json')
    await expect(getLintConfig(path.join('/project', 'nested', 'file.sas')))
      .rejects.toThrow(nearest)
    expect(mockedReadFile).toHaveBeenCalledTimes(1)
  })

  it('scopes fallback settings and ignore roots to the document workspace', async () => {
    const document = path.join('/other', 'nested', 'file.sas')
    const uri = { fsPath: document }
    ;(workspace as any).getWorkspaceFolder = jest.fn(() => ({ uri: { fsPath: '/other' } }))
    ;(require('vscode').Uri as any).file.mockReturnValue(uri)
    const config = await getLintConfig(document)
    expect(mockedGetConfiguration).toHaveBeenCalledWith('sasjs-for-vscode', uri)
    expect(require('../getLintConfig').getLintConfigRoot(config)).toBe('/other')
  })

  it('falls back to the default configuration', async () => {
    const config = await getLintConfig()

    expect(config).toBeInstanceOf(LintConfig)
    expect(config).toEqual(new LintConfig(DefaultLintConfiguration))
    // no file at either path, so nothing is read at all
    expect(mockedReadFile).not.toHaveBeenCalled()
  })

  it('reads .sasjslint from the project when one is there', async () => {
    mockedFileExists.mockResolvedValue(true)
    mockedReadFile.mockResolvedValue(
      JSON.stringify({ ...DefaultLintConfiguration, indentationMultiple: 4 })
    )

    const config = await getLintConfig()

    expect(mockedReadFile).toHaveBeenCalledWith(projectConfig)
    expect(config.indentationMultiple).toEqual(4)
  })

  it('merges the extension setting over the defaults', async () => {
    withExtensionSetting({ lintConfig: { indentationMultiple: 3 } })

    const config = await getLintConfig()

    expect(config.indentationMultiple).toEqual(3)
  })

  it('ignores an empty extension setting', async () => {
    withExtensionSetting({ lintConfig: {} })

    expect(await getLintConfig()).toEqual(
      new LintConfig(DefaultLintConfiguration)
    )
  })

  it('reports a project .sasjslint that is not JSON, naming the file', async () => {
    // A malformed file is not an absent one: falling back would lint against
    // rules the file does not state, and mark the code with them.
    mockedFileExists.mockResolvedValue(true)
    mockedReadFile.mockResolvedValue('not json')

    const error = (await getLintConfig().catch((e: Error) => e)) as Error

    expect(error).toBeInstanceOf(Error)
    // built with path.join in both places, so the message matches on Windows too
    expect(error.message).toContain(projectConfig)
    expect(error.message).toContain('is not valid JSON')
    // the pointer an editor then resolves - the linter's own address, not the
    // cli.sasjs.io document that only $refs it
    expect(error.message).toContain(lintSchemaUrl)
  })

  it('does not silently skip a config when discovery gets a permission error', async () => {
    mockedFileExists.mockRejectedValue(Object.assign(new Error('permission denied'), { code: 'EACCES' }))
    await expect(getLintConfig('/project/file.sas')).rejects.toThrow('permission denied')
  })

  it('reports a config that is present but cannot be read', async () => {
    // present-but-unreadable is not "no configuration": substituting the
    // defaults would change the rules without saying so, which is the case
    // this PR closes for a file that will not parse
    mockedFileExists.mockResolvedValue(true)
    mockedReadFile.mockRejectedValue(
      Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })
    )

    await expect(getLintConfig()).rejects.toThrow('EACCES')
  })

  it('reports a home .sasjslint that is not JSON too', async () => {
    // no project file, a home file that does not parse
    mockedFileExists.mockImplementation((filePath: string) =>
      Promise.resolve(filePath === homeConfig)
    )
    mockedReadFile.mockResolvedValue('{ "noTrailingSpaces": true // no }')

    await expect(getLintConfig()).rejects.toThrow(
      `${homeConfig} is not valid JSON`
    )
  })
})
