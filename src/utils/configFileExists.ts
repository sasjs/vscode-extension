import * as fs from 'fs/promises'

export const configFileExists = async (filePath: string): Promise<boolean> => {
  try {
    await fs.access(filePath)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      try {
        await fs.lstat(filePath)
      } catch (statError) {
        if ((statError as NodeJS.ErrnoException).code === 'ENOENT') {
          return false
        }
        throw statError
      }
    }
    throw error
  }
}
