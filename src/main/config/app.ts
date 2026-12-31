import { readFile, writeFile, rename, copyFile, unlink } from 'fs/promises'
import { safeStorage } from 'electron'
import { appConfigPath } from '../utils/dirs'
import { parseYaml, stringifyYaml } from '../utils/yaml'
import { deepMerge } from '../utils/merge'
import { defaultConfig } from '../utils/template'
import { readFileSync, existsSync } from 'fs'
import { systemCoreDefaultPath, systemCoreOnlyBuild } from '../../shared/build-flags'
import { notifyConfigOperation } from '../resolve/webhook'

let appConfig: AppConfig
let writePromise: Promise<void> = Promise.resolve()

function decodeConfig(config: AppConfig): AppConfig {
  // Old fork installations used beta for the rolling channel.
  if (String(config.updateChannel) === 'beta') config.updateChannel = 'rolling'
  // Earlier builds encrypted these fields before upstream moved service auth to its own store.
  for (const key of ['extensionApiToken', 'systemCorePath', 'serviceAuthKey'] as const) {
    const value = config[key]
    if (typeof value !== 'string' || !value.startsWith('enc:')) continue
    try {
      config[key] = safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'))
    } catch {
      config[key] = ''
    }
  }
  return config
}

function encodeConfig(config: AppConfig): AppConfig {
  if (!safeStorage.isEncryptionAvailable()) return config
  const stored = { ...config }
  for (const key of ['extensionApiToken', 'serviceAuthKey'] as const) {
    const value = config[key]
    if (value) stored[key] = 'enc:' + safeStorage.encryptString(value).toString('base64')
  }
  return stored
}

function applyBuildConfig(config: AppConfig): AppConfig {
  if (!systemCoreOnlyBuild) return config

  return {
    ...config,
    core: 'system',
    systemCorePath: config.systemCorePath || systemCoreDefaultPath
  }
}

function isValidConfig(config: unknown): config is AppConfig {
  if (!config || typeof config !== 'object') return false
  const cfg = config as Partial<AppConfig>
  return 'sysProxy' in cfg && typeof cfg.sysProxy === 'object' && cfg.sysProxy !== null
}

async function safeWriteConfig(content: string): Promise<void> {
  const configPath = appConfigPath()
  const tmpPath = `${configPath}.tmp`
  const backupPath = `${configPath}.backup`

  try {
    await writeFile(tmpPath, content, 'utf-8')
    if (existsSync(configPath)) {
      await copyFile(configPath, backupPath)
      if (process.platform === 'win32') {
        await unlink(configPath)
      }
    }
    if (existsSync(tmpPath)) {
      await rename(tmpPath, configPath)
    }
  } catch (e) {
    if (existsSync(tmpPath)) {
      try {
        await unlink(tmpPath)
      } catch {
        // ignore
      }
    }
    throw e
  }
}

export async function getAppConfig(force = false): Promise<AppConfig> {
  if (force || !appConfig) {
    try {
      const data = await readFile(appConfigPath(), 'utf-8')
      const parsed = parseYaml<AppConfig>(data)
      if (!parsed || !isValidConfig(parsed)) {
        const backup = await readFile(`${appConfigPath()}.backup`, 'utf-8')
        appConfig = decodeConfig(parseYaml<AppConfig>(backup))
      } else {
        appConfig = decodeConfig(parsed)
      }
    } catch (e) {
      appConfig = defaultConfig
    }
  }
  if (typeof appConfig !== 'object') appConfig = defaultConfig
  appConfig = applyBuildConfig(appConfig)
  return appConfig
}

export async function patchAppConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  const previousPromise = writePromise
  const currentPromise = (async () => {
    await previousPromise
    const nextConfig = applyBuildConfig(deepMerge(structuredClone(appConfig), patch))
    await safeWriteConfig(stringifyYaml(encodeConfig(nextConfig)))
    appConfig = nextConfig
  })()
  writePromise = currentPromise.catch(() => {})
  await currentPromise
  notifyConfigOperation('patchAppConfig', patch)
  return appConfig
}

export function getAppConfigSync(): AppConfig {
  try {
    const raw = readFileSync(appConfigPath(), 'utf-8')
    const data = parseYaml<AppConfig>(raw)
    if (typeof data === 'object' && data !== null) {
      if (data.systemCorePath?.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
        data.systemCorePath = safeStorage.decryptString(
          Buffer.from(data.systemCorePath.slice(4), 'base64')
        )
      }
      return applyBuildConfig(data)
    }
    return applyBuildConfig(defaultConfig)
  } catch (e) {
    return applyBuildConfig(defaultConfig)
  }
}
