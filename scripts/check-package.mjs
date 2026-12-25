import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const requiredFiles = [
  'index.js',
  'client.js',
  'cordis.patch.yml',
  'host/screenshot-service.js',
  'native/region-capture.ps1',
  'native/RegionCapture.cs',
  'locale/en.json',
  'locale/zh.json',
  'icon.svg',
  'README.md',
  'README.zh.md',
  'CHANGELOG.md',
  'LICENSE',
  'docs/DESIGN.md',
  '.github/workflows/ci.yml',
]

for (const relative of requiredFiles) {
  const info = await stat(path.join(root, relative))
  assert.ok(info.isFile() && info.size > 0, `${relative} must exist and be non-empty`)
}

assert.equal(manifest.type, 'module')
assert.equal(manifest.license, 'MIT')
assert.equal(manifest.exports['.'], './index.js')
assert.equal(manifest.exports['./client'], './client.js')
assert.ok(manifest.files.includes('host'))
assert.ok(manifest.files.includes('native'))
assert.ok(manifest.files.includes('client.js'))
assert.ok(manifest.files.includes('index.js'))
assert.ok(manifest.engines.dsh.length > 0)

for (const locale of ['en', 'zh']) {
  const text = JSON.parse(await readFile(path.join(root, 'locale', `${locale}.json`), 'utf8'))
  assert.ok(text.meta.title.trim().length > 0, `${locale} title is empty`)
  assert.ok(text.meta.description.trim().length > 0, `${locale} description is empty`)
  assert.ok(!/TODO|FIXME|placeholder/i.test(text.meta.title + text.meta.description), `${locale} metadata is unfinished`)
  assert.equal(text.meta.detail, undefined, 'meta.detail is declared only when a detail document exists')
}

const icon = await readFile(path.join(root, 'icon.svg'), 'utf8')
assert.match(icon, /<svg\b[^>]*viewBox="0 0 \d+ \d+"/i)
assert.doesNotMatch(icon, /<script\b|<foreignObject\b|\bon\w+\s*=|href=/i)

// The browser artifact is a classic script consumed by the client module
// loader. Compile it without executing it so a syntax error fails packaging.
new vm.Script(await readFile(path.join(root, 'client.js'), 'utf8'), { filename: 'client.js' })

const host = await import(pathToFileURL(path.join(root, 'index.js')).href)
assert.equal(typeof host.apply, 'function')
assert.deepEqual(host.inject, ['connection'])

const patch = await readFile(path.join(root, 'cordis.patch.yml'), 'utf8')
assert.match(patch, /name:\s*['"]?dsh-region-screenshot['"]?/)
assert.match(patch, /id:\s*region-screenshot/)

console.log(`Package check passed: ${manifest.name}@${manifest.version}`)
