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
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

import { GroupStatusSection } from './group-status-section'
import { UNASSIGNED_VENDOR } from '../constants'
import { classifyModelStatus } from '../lib/status'
import type { ModelStatusVendor } from '../types'

/** 供应商层级的汇总，口径与分组、模型完全一致，避免三处数字互相矛盾。 */
function summarizeVendor(vendor: ModelStatusVendor) {
  let healthy = 0
  let problem = 0
  let noRecord = 0
  let models = 0
  let lastTs = 0
  for (const group of vendor.groups) {
    for (const model of group.models) {
      models += 1
      const kind = classifyModelStatus(model)
      if (kind === 'healthy') healthy += 1
      else if (kind === 'degraded' || kind === 'unavailable') problem += 1
      else noRecord += 1
      if (model.last_bucket_ts > lastTs) lastTs = model.last_bucket_ts
    }
  }
  return { healthy, problem, noRecord, models, lastTs }
}

/**
 * 一个供应商一张卡片：卡片头部是供应商汇总，卡片内按分组区块依次展示模型状态。
 *
 * 带 `@container/vendor`，分组区块的状态表通过容器查询按卡片宽度隐藏次要列，
 * 这样同一个卡片在两列网格和单列窄屏下都不必改结构。
 */
export function VendorStatusCard(props: { vendor: ModelStatusVendor }) {
  const { t } = useTranslation()
  // 供应商多时整页会很长，默认展开、允许手动折叠。
  const [expanded, setExpanded] = useState(true)
  const summary = summarizeVendor(props.vendor)
  const vendorLabel =
    props.vendor.vendor === UNASSIGNED_VENDOR
      ? t('Model Status: unassigned vendor')
      : props.vendor.vendor

  return (
    <Card className='@container/vendor mb-3 gap-0 overflow-hidden py-0 break-inside-avoid'>
      <CardHeader className='bg-muted/40 border-b px-3 py-2'>
        <CardTitle className='flex flex-wrap items-center gap-x-3 gap-y-1 text-sm'>
          <button
            type='button'
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            className='flex items-center gap-1.5 font-semibold hover:opacity-80'
          >
            <ChevronDown
              className={cn(
                'size-3.5 transition-transform',
                !expanded && '-rotate-90'
              )}
              aria-hidden='true'
            />
            {vendorLabel}
          </button>
          <span className='text-muted-foreground text-xs font-normal'>
            {t('Model Status: group count', {
              count: props.vendor.groups.length,
            })}
          </span>
          <span className='text-xs font-normal'>
            <span className='text-emerald-600 dark:text-emerald-400'>
              {t('Model Status: healthy count', { count: summary.healthy })}
            </span>
            {' · '}
            <span
              className={
                summary.problem > 0
                  ? 'text-destructive'
                  : 'text-muted-foreground'
              }
            >
              {t('Model Status: problem count', { count: summary.problem })}
            </span>
            {' · '}
            <span className='text-muted-foreground'>
              {t('Model Status: no record count', { count: summary.noRecord })}
            </span>
          </span>
        </CardTitle>
      </CardHeader>
      {expanded ? (
        <CardContent className='p-0'>
          <div className='divide-y'>
            {props.vendor.groups.map((group) => (
              <GroupStatusSection key={group.group} group={group} />
            ))}
          </div>
        </CardContent>
      ) : null}
    </Card>
  )
}
