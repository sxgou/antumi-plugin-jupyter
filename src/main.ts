import { runPlugin } from '@antumi/plugin-sdk'
import manifest from '../manifest.json' with { type: 'json' }
import { pageHandlers } from './page-handlers.js'

runPlugin({ manifest, pages: { jupyter: pageHandlers } })
