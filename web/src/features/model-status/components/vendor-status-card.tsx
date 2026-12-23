/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useTranslation } from 'react-i18next'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

import { UNASSIGNED_VENDOR } from '../constants'
import { classifyModelStatus } from '../lib/status'
import type { ModelStatusVendor } from '../types'
import { GroupStatusSection } from './group-status-section'

/** 供应商层级的汇总，口径与分组、模型完全一致，避免三处数字互相矛盾。 */
function summarizeVendor(vendor: ModelStatusVendor) {
  let healthy = 0
  let problem = 0
  let noRecord = 0
  for (const group of vendor.groups) {
    for (const model of group.models) {
      const kind = classifyModelStatus(model)
      if (kind === 'healthy') healthy += 1
      else if (kind === 'degraded' || kind === 'unavailable') problem += 1
      else noRecord += 1
    }
  }
  return { healthy, problem, noRecord }
}

/**
 * 一个供应商一张卡片：卡片头部是供应商汇总，卡片内按分组区块依次展示模型状态。
 * 供应商层始终展开，折叠只发生在分组层（见 GroupStatusSection）。
 *
 * 带 `@container/vendor`，分组区块的状态表通过容器查询按卡片宽度隐藏次要列，
 * 这样同一个卡片在两列网格和单列窄屏下都不必改结构。
 */
export function VendorStatusCard(props: { vendor: ModelStatusVendor }) {
  const { t } = useTranslation()
  const summary = summarizeVendor(props.vendor)
  const vendorLabel =
    props.vendor.vendor === UNASSIGNED_VENDOR
      ? t('Model Status: unassigned vendor')
      : props.vendor.vendor

  // 这是各状态的模型数量占比，不是按时间绘制的可用率曲线。
  const segments = [
    {
      count: summary.healthy,
      color: 'bg-success',
      label: t('Model Status: healthy count', { count: summary.healthy }),
    },
    {
      count: summary.problem,
      color: 'bg-destructive',
      label: t('Model Status: problem count', { count: summary.problem }),
    },
    {
      count: summary.noRecord,
      color: 'bg-muted-foreground/50',
      label: t('Model Status: no record count', { count: summary.noRecord }),
    },
  ].filter((segment) => segment.count > 0)

  return (
    <Card className='@container/vendor mb-2 break-inside-avoid gap-0 overflow-hidden rounded-lg py-0 shadow-xs'>
      <CardHeader className='bg-muted/45 rounded-none px-3 py-2'>
        <CardTitle className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5'>
          <div className='flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1'>
            <h3 className='text-sm font-semibold wrap-anywhere'>
              {vendorLabel}
            </h3>
            <span className='text-muted-foreground text-xs font-normal tabular-nums'>
              {t('Model Status: group count', {
                count: props.vendor.groups.length,
              })}
            </span>
          </div>
          {segments.length > 0 ? (
            <div className='ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 text-xs font-medium tabular-nums'>
              <span
                aria-hidden='true'
                className='hidden h-1.5 w-16 shrink-0 gap-px overflow-hidden rounded-full @min-[450px]/vendor:flex'
              >
                {segments.map((segment) => (
                  <span
                    key={segment.color}
                    className={segment.color}
                    style={{ flex: segment.count }}
                  />
                ))}
              </span>
              {segments.map((segment) => (
                <span
                  key={segment.color}
                  className='inline-flex items-center gap-1'
                >
                  <span
                    aria-hidden='true'
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      segment.color
                    )}
                  />
                  {segment.label}
                </span>
              ))}
            </div>
          ) : null}
        </CardTitle>
      </CardHeader>
      <CardContent className='border-t p-0'>
        <div className='divide-y'>
          {props.vendor.groups.map((group) => (
            <GroupStatusSection key={group.group} group={group} />
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
