import * as fs from 'fs/promises'
import { configFileExists } from './configFileExists'

jest.mock('fs/promises', () => ({ access: jest.fn(), lstat: jest.fn() }))
const access = fs.access as jest.Mock
const lstat = fs.lstat as jest.Mock

test('treats only ENOENT as absent and reports other filesystem failures', async () => {
  access.mockRejectedValueOnce(Object.assign(new Error('missing'), { code: 'ENOENT' }))
  lstat.mockRejectedValueOnce(Object.assign(new Error('missing'), { code: 'ENOENT' }))
  expect(await configFileExists('/missing/.sasjslint')).toBe(false)
  access.mockRejectedValueOnce(Object.assign(new Error('denied'), { code: 'EACCES' }))
  await expect(configFileExists('/private/.sasjslint')).rejects.toThrow('denied')
})
