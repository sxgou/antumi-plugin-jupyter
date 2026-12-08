import { expect, test } from 'vitest'
import { PluginManifest } from '@antumi/plugin-sdk'
import manifest from '../manifest.json' with { type: 'json' }

test('the manifest declares the Jupyter page and no sources', () => {
  const parsed = PluginManifest.parse(manifest)
  expect(parsed.id).toBe('antumi.jupyter')
  expect(parsed.contributes.pages.map((page) => page.id)).toEqual(['jupyter'])
  expect(parsed.contributes.sources).toEqual([])
  expect(parsed.entry).toEqual({ runtime: 'node', main: 'main.mjs' })
  expect(parsed.engines.antumi).toContain('0.21.8')
})
