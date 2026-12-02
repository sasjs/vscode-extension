import * as fs from 'fs/promises'
import * as path from 'path'
import ignore from 'ignore'
import { LintConfig } from '@sasjs/lint'
import { configFileExists } from './configFileExists'

/** Apply ancestor, workspace and selected-config ignore rules without changing cwd. */
export const isIgnoredForConfig = async (
  filePath: string,
  config: LintConfig,
  root: string,
  workspaceRoot: string = root
): Promise<boolean> => {
  const relative = path.relative(root, filePath)
  if (!relative || path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) {
    return false
  }

  const readGitignore = async (directory: string): Promise<string> => {
    try {
      return await fs.readFile(path.join(directory, '.gitignore'), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error
      }
      return ''
    }
  }

  let ancestor = path.dirname(workspaceRoot)
  let projectRoot: string | undefined
  const selectedAtWorkspace = root === workspaceRoot && await configFileExists(path.join(root, '.sasjslint'))
  while (ancestor !== workspaceRoot && !selectedAtWorkspace) {
    if (ancestor === root) {
      break
    }
    let found = false
    for (const marker of ['.sasjslint', path.join('sasjs', 'sasjsconfig.json')]) {
      try {
        await fs.access(path.join(ancestor, marker))
        found = true
        break
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw error
        }
      }
    }
    if (found) {
      projectRoot = ancestor
      break
    }
    const parent = path.dirname(ancestor)
    if (parent === ancestor) {
      break
    }
    ancestor = parent
  }

  const directories = [...new Set([projectRoot, workspaceRoot, root].filter((item): item is string => !!item))]
    .filter((directory) => {
      const rel = path.relative(directory, filePath)
      return !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`)
    })
    .sort((a, b) => a.length - b.length)

  let ignored = false
  for (const directory of directories) {
    const rel = path.relative(directory, filePath)
    const matcher = ignore().add(await readGitignore(directory))
    if (directory === root) {
      matcher.add(config.ignoreList)
    }
    const parent = path.dirname(rel)
    if (parent !== '.' && matcher.ignores(`${parent}${path.sep}`)) {
      return true
    }
    const result = matcher.test(rel)
    if (result.ignored) {
      ignored = true
    } else if (result.unignored) {
      ignored = false
    }
  }
  const configMatch = ignore().add(config.ignoreList).test(relative)
  if (configMatch.ignored) {
    return true
  }
  return configMatch.unignored ? false : ignored
}
