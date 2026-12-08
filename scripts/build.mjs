import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { build } from 'esbuild'
import { zipSync } from 'fflate'
import { PluginManifest } from '@antumi/plugin-sdk'

const root = fileURLToPath(new URL('../', import.meta.url))
const manifest = PluginManifest.parse(JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8')))
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
if (pkg.version !== manifest.version) throw new Error('package.json and manifest.json versions must match')
if (manifest.entry.main !== 'main.mjs') throw new Error('Expected main.mjs as the plugin entry')
const page = manifest.contributes.pages[0]
if (!page || manifest.contributes.pages.length !== 1 || page.id !== 'jupyter') throw new Error('Expected exactly the jupyter page')
if (!page.entry.startsWith('page/')) throw new Error('Expected the page under page/')

const dist = path.join(root, 'dist')
const artifact = path.join(dist, 'plugin')
await rm(dist, { recursive: true, force: true })
await mkdir(path.join(artifact, 'page'), { recursive: true })

await build({
  entryPoints: [path.join(root, 'src/main.ts')],
  outfile: path.join(artifact, 'main.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  logLevel: 'warning'
})

// Plugin page scripts must be classic scripts: ES modules and inline scripts do not run there.
await build({
  entryPoints: [path.join(root, 'page/main.ts')],
  outfile: path.join(artifact, 'page/main.js'),
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'chrome120',
  logLevel: 'warning'
})

await cp(path.join(root, 'page/index.html'), path.join(artifact, 'page/index.html'))
await cp(path.join(root, 'page/main.css'), path.join(artifact, 'page/main.css'))

const metadata = `${JSON.stringify(manifest, null, 2)}\n`
await writeFile(path.join(artifact, 'manifest.json'), metadata)

const files = {}
for (const relative of ['manifest.json', 'main.mjs', 'page/index.html', 'page/main.js', 'page/main.css']) {
  files[relative] = new Uint8Array(await readFile(path.join(artifact, relative)))
}
const name = `${pkg.name}-${pkg.version}.zip`
await writeFile(path.join(dist, name), zipSync(files))
process.stdout.write(`Built dist/${name}\n`)
