import { createHash } from 'node:crypto'
import AdmZip from 'adm-zip'

interface Build {
  id: number
  head_sha: string
}

interface Artifact {
  id: number
  name: string
  expired: boolean
  digest: string
}

async function get(path: string): Promise<Response> {
  const token = process.env.GITHUB_TOKEN
  if (!token) throw new Error('Missing GITHUB_TOKEN to read Mihomo build artifacts')
  const response = await fetch('https://api.github.com/repos/MetaCubeX/mihomo/actions/' + path, {
    headers: { Authorization: 'Bearer ' + token }
  })
  if (!response.ok) throw new Error(`Mihomo Actions ${path}: HTTP ${response.status}`)
  return response
}

// Alpha releases are replaced in place. A failed upload may leave only version.txt.
export async function getAlphaArchive(
  version: string,
  name: string,
  file: string
): Promise<Buffer> {
  const sha = /^alpha-([a-f0-9]{7,40})$/.exec(version)?.[1]
  if (!sha) throw new Error('Invalid Mihomo alpha version')
  const builds = await get(
    'workflows/build.yml/runs?branch=Alpha&event=push&status=success&per_page=10'
  )
  const { workflow_runs }: { workflow_runs: Build[] } = await builds.json()
  const run = workflow_runs.find((item) => item.head_sha.startsWith(sha))
  if (!run) throw new Error(`No successful Mihomo build for ${version}`)

  const list = await get(`runs/${run.id}/artifacts?name=${encodeURIComponent(name)}`)
  const { artifacts }: { artifacts: Artifact[] } = await list.json()
  const artifact = artifacts.find((item) => item.name === name && !item.expired)
  if (!artifact) throw new Error(`Missing Mihomo artifact ${name} for ${version}`)

  const archive = await get(`artifacts/${artifact.id}/zip`)
  const bytes = Buffer.from(await archive.arrayBuffer())
  if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== artifact.digest) {
    throw new Error('Mihomo artifact digest mismatch')
  }
  const entry = new AdmZip(bytes).getEntry(file)
  if (!entry) throw new Error(`Missing ${file} in verified Mihomo artifact`)
  console.log(`Using ${file} from MetaCubeX/mihomo Actions run ${run.id}`)
  return entry.getData()
}
