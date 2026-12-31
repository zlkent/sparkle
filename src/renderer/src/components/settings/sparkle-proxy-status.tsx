import { Button, Input, Switch, Tooltip } from '@heroui/react'

import React, { useState } from 'react'
import SettingCard from '../base/base-setting-card'
import SettingItem from '../base/base-setting-item'
import EditableList from '../base/base-list-editor'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import {
  resetExtensionApiToken,
  restartExtensionApiServer,
  writeClipboardText
} from '@renderer/utils/ipc'
import { notify } from '@renderer/utils/notification'
import { IoIosHelpCircle } from 'react-icons/io'
import { BiCopy } from 'react-icons/bi'

const SparkleProxyStatus: React.FC = () => {
  const { appConfig, patchAppConfig, mutateAppConfig } = useAppConfig()
  const {
    extensionApiEnabled = false,
    extensionApiPort = 14123,
    extensionApiToken = '',
    extensionApiAllowedOrigins: allowedOrigins = []
  } = appConfig || {}
  const [originsDraft, setOriginsDraft] = useState<string[]>()
  const [portDraft, setPortDraft] = useState<string>()
  const [saving, setSaving] = useState(false)
  const port = Number(portDraft)
  const validPort = Number.isInteger(port) && port >= 1 && port <= 65535

  const saveAndRestart = async (patch: Partial<AppConfig>): Promise<void> => {
    setSaving(true)
    try {
      if (!(await patchAppConfig(patch))) return
      if (patch.extensionApiPort !== undefined) setPortDraft(undefined)
      if (patch.extensionApiAllowedOrigins) {
        setOriginsDraft((current) =>
          current === patch.extensionApiAllowedOrigins ? undefined : current
        )
      }
      await restartExtensionApiServer()
    } catch (error) {
      notify(error, { variant: 'danger' })
    } finally {
      mutateAppConfig()
      setSaving(false)
    }
  }

  return (
    <SettingCard header="Sparkle Proxy Status">
      <SettingItem
        compatKey="legacy"
        title="浏览器扩展 API"
        actions={
          <Tooltip delay={0}>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              data-color="default"
              aria-label="扩展 API 说明"
            >
              <IoIosHelpCircle className="text-lg" />
            </Button>
            <Tooltip.Content>
              仅监听 127.0.0.1，只读查询；必须携带 Bearer Token。建议同时配置允许的扩展 Origin。
            </Tooltip.Content>
          </Tooltip>
        }
        divider={extensionApiEnabled}
      >
        <Switch
          size="sm"
          aria-label="浏览器扩展 API"
          isSelected={extensionApiEnabled}
          isDisabled={!appConfig || saving}
          onChange={(enabled) => saveAndRestart({ extensionApiEnabled: enabled })}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Content>
        </Switch>
      </SettingItem>

      {extensionApiEnabled && (
        <>
          <SettingItem compatKey="legacy" title="扩展 API 端口" divider>
            <div className="flex gap-2">
              {portDraft !== undefined && (
                <Button
                  size="sm"
                  variant="primary"
                  data-color="primary"
                  isDisabled={saving || !validPort}
                  onPress={() => saveAndRestart({ extensionApiPort: port })}
                >
                  确认
                </Button>
              )}
              <Input
                aria-label="扩展 API 端口"
                type="number"
                className="w-[120px]"
                value={portDraft ?? String(extensionApiPort)}
                min={1}
                max={65535}
                disabled={saving}
                onChange={(event) => {
                  const value = event.target.value
                  setPortDraft(value === String(extensionApiPort) ? undefined : value)
                }}
              />
            </div>
          </SettingItem>

          <SettingItem
            compatKey="legacy"
            title="扩展 API Token"
            actions={
              <div className="flex items-center gap-1">
                <Button
                  aria-label="复制扩展 API Token"
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  data-color="default"
                  isDisabled={saving || !extensionApiToken}
                  onPress={async () => {
                    try {
                      await writeClipboardText(extensionApiToken)
                      notify('Token 已复制', { variant: 'success', forceToast: true })
                    } catch (error) {
                      notify(error, { variant: 'danger' })
                    }
                  }}
                >
                  <BiCopy className="text-lg" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  data-color="default"
                  isDisabled={saving}
                  onPress={async () => {
                    setSaving(true)
                    try {
                      await resetExtensionApiToken()
                    } catch (error) {
                      notify(error, { variant: 'danger' })
                    } finally {
                      mutateAppConfig()
                      setSaving(false)
                    }
                  }}
                >
                  重置
                </Button>
              </div>
            }
            divider
          >
            <Input
              aria-label="扩展 API Token"
              className="min-w-0 w-[60%] font-mono"
              type="text"
              value={extensionApiToken}
              readOnly
            />
          </SettingItem>

          <SettingItem
            compatKey="legacy"
            title="允许的 Origin"
            actions={
              <Tooltip delay={0}>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  data-color="default"
                  aria-label="Origin 说明"
                >
                  <IoIosHelpCircle className="text-lg" />
                </Button>
                <Tooltip.Content>
                  留空表示不做 Origin 白名单校验；建议填 chrome-extension://&lt;你的扩展 ID&gt;
                </Tooltip.Content>
              </Tooltip>
            }
          >
            {originsDraft && (
              <Button
                size="sm"
                variant="primary"
                data-color="primary"
                isDisabled={saving}
                onPress={() => saveAndRestart({ extensionApiAllowedOrigins: originsDraft })}
              >
                确认
              </Button>
            )}
          </SettingItem>
          <EditableList
            items={originsDraft ?? allowedOrigins}
            placeholder="chrome-extension://<扩展 ID>"
            onChange={(list) => {
              const next = list as string[]
              const unchanged =
                next.length === allowedOrigins.length &&
                next.every((value, index) => value === allowedOrigins[index])
              setOriginsDraft(unchanged ? undefined : next)
            }}
            divider={false}
          />
        </>
      )}
    </SettingCard>
  )
}

export default SparkleProxyStatus
