import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(
  new URL('../src/renderer/src/components/settings/sparkle-proxy-status.tsx', import.meta.url),
  'utf8'
)
const tokenInput = source
  .match(/<Input\b[^<>]*\/>/g)
  ?.find((input) => /\svalue=\{extensionApiToken\}/.test(input))

assert.ok(tokenInput, 'Sparkle Proxy Status token input not found')
assert.match(tokenInput, /\stype="text"/, 'Ext API token must be rendered in plain text')
assert.match(tokenInput, /\sreadOnly(?=\s|\/>)/, 'Ext API token must be read-only')

console.log('PASS: Ext API token is rendered in plain text and read-only')
