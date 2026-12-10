import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const lock = JSON.parse(await readFile(resolve(root, 'package-lock.json'), 'utf8'))
const packages = lock.packages
const runtimeDependencies = packages['']?.dependencies ?? {}
const visited = new Map()
const notices = new Map()

function resolveDependency(fromPath, dependencyName) {
  let directory = fromPath
  while (directory) {
    const candidate = directory === 'node_modules'
      ? posix.join(directory, dependencyName)
      : posix.join(directory, 'node_modules', dependencyName)
    if (packages[candidate]) return candidate

    const parent = posix.dirname(directory)
    if (parent === directory) break
    directory = parent
  }
}

async function visit(packagePath) {
  if (visited.has(packagePath)) return

  const entry = packages[packagePath]
  if (!entry?.license) {
    throw new Error(`Missing SPDX license metadata for ${packagePath}.`)
  }

  const packageName = packagePath.slice(packagePath.lastIndexOf('node_modules/') + 'node_modules/'.length)
  visited.set(packagePath, `${packageName}@${entry.version} (${entry.license}) [${packagePath}]`)

  const packageDirectory = resolve(root, packagePath)
  const licenseFiles = (await readdir(packageDirectory))
    .filter((name) => /^(?:license|licence|copying|notice|copyright)(?:[-_.].*)?$|^third[-_.]?party[-_.]?notice/i.test(name))
    .sort()

  if (licenseFiles.length === 0) {
    throw new Error(`No license or notice file found for ${packageName}@${entry.version}.`)
  }

  for (const fileName of licenseFiles) {
    const text = await readFile(resolve(packageDirectory, fileName), 'utf8')
    const digest = createHash('sha256').update(text).digest('hex')
    const key = `${entry.license}:${digest}`
    const notice = notices.get(key) ?? { license: entry.license, packages: new Set(), text }
    notice.packages.add(`${packageName}@${entry.version} (${fileName})`)
    notices.set(key, notice)
  }

  const dependencies = new Map([
    ...Object.keys(entry.dependencies ?? {}).map((name) => [name, false]),
    ...Object.keys(entry.optionalDependencies ?? {}).map((name) => [name, true]),
    ...Object.keys(entry.peerDependencies ?? {}).map((name) => [
      name,
      entry.peerDependenciesMeta?.[name]?.optional ?? false,
    ]),
  ])
  for (const [dependencyName, isOptional] of dependencies) {
    const childPath = resolveDependency(packagePath, dependencyName)
    if (!childPath) {
      if (isOptional) continue
      throw new Error(`Could not resolve ${dependencyName} required by ${packageName}@${entry.version}.`)
    }
    await visit(childPath)
  }
}

for (const dependencyName of Object.keys(runtimeDependencies).sort()) {
  const packagePath = resolveDependency('node_modules', dependencyName)
  if (!packagePath) throw new Error(`Could not resolve runtime dependency ${dependencyName}.`)
  await visit(packagePath)
}

const output = [
  'SpiegelForge Sentinel browser runtime third-party licenses',
  'Generated from package-lock.json and the installed npm package files.',
  'License texts and notices below are reproduced verbatim from those package files.',
  '',
  `Runtime packages (${visited.size}):`,
  ...[...visited.values()].sort().map((entry) => `- ${entry}`),
  '',
  'Verbatim license and notice texts:',
  '',
]

for (const notice of [...notices.values()].sort((left, right) =>
  left.license.localeCompare(right.license)
  || [...left.packages].sort()[0].localeCompare([...right.packages].sort()[0]))) {
  output.push(
    `--- Package SPDX ${notice.license}: ${[...notice.packages].sort().join(', ')} ---`,
    notice.text,
    '',
  )
}

await writeFile(resolve(root, 'THIRD-PARTY-LICENSES.txt'), `${output.join('\n')}\n`, 'utf8')
console.log(`Generated notices for ${visited.size} runtime packages (${notices.size} distinct texts).`)
