import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const publicDirectory = resolve(root, 'public')

await mkdir(publicDirectory, { recursive: true })
await Promise.all(
  [
    'LICENSE',
    'COPYRIGHT',
    'THIRD-PARTY-LICENSES.txt',
    'THIRD-PARTY-GATEWAY-LICENSES.txt',
  ].map((fileName) =>
    copyFile(resolve(root, fileName), resolve(publicDirectory, fileName))),
)
