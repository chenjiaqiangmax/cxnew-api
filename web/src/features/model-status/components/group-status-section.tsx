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
import dayjs from '@/lib/dayjs'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  StaticDataTable,
  staticDataTableClassNames as tableStyles,
} from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import { cn } from '@/lib/utils'

import { classifyModelStatus, modelStatusLabelKey, type ModelStatusKind } from '../lib/status'
import type { ModelStatusGroup, ModelStatusModel } from '../types'

/** 小时桶起点 → 「MM-DD HH:00」。精度只到小时，不假装是精确时刻。 */
function formatBucket(ts: number): string {
  return dayjs(ts * 1000).format('MM-DD HH:00')
}

/** 耗时按量级自适应：1 秒以下用毫秒，以上用秒并保留一位小数。 */
function formatDuration(ms: number): string {
  if (ms <= 0) return '—'
  if (ms < 1000) return `${ms} ms`
  return `${(ms / 1000).toFixed(1)} s`
}

/**
 * 状态 → 通用 StatusBadge 的变体。
 *
 * 复用组件里已有的 success / warning / danger / neutral 四档，
 * 不再新造一套颜色映射。
 */
const STATUS_VARIANT: Record<
  ModelStatusKind,
  'success' | 'warning' | 'danger' | 'neutral'
> = {
  healthy: 'success',
  degraded: 'warning',
  unavailable: 'danger',
  insufficient: 'neutral',
  unknown: 'neutral',
}

/** 区块头部的「组内汇总」，与概览卡同一套判定，避免两处口径不一致。 */
function summarizeGroup(models: ModelStatusModel[]) {
  let healthy = 0
  let problem = 0
  let noRecord = 0
  let lastTs = 0
  for (const model of models) {
    const kind = classifyModelStatus(model)
    if (kind === 'healthy') healthy += 1
    else if (kind === 'degraded' || kind === 'unavailable') problem += 1
    else noRecord += 1
    if (model.last_bucket_ts > lastTs) lastTs = model.last_bucket_ts
  }
  return { healthy, problem, noRecord, lastTs }
}

/**
 * 供应商卡片里的一个分组区块：可折叠的分组标题行 + 展开后的模型状态表。
 *
 * 不再单独包 Card——卡片只作为供应商的最外层容器，嵌套卡片会把层级压扁。
 * 首字/平均耗时两列用容器查询按卡片实际宽度隐藏，避免两列布局时把表格挤爆；
 * 「最近检测」是需求要求展示的列，任何宽度下都保留。
 *
 * 阈值 560px 来自实测：单元格用 px-1 紧凑内边距后，七列全展开约需 540px 内容宽度。
 * 1440 视口两列时卡片宽约 585px（内容区 559px）刚好放得下；1280 视口两列时卡片
 * 只有约 505px，放不下会横向溢出，所以窄于 560px 时先收起这两列。
 */

/** 分组层级的整体状态：只要有一个异常就算异常，全好算正常，其余算波动。 */
function groupStatusKind(
  summary: ReturnType<typeof summarizeGroup>,
  total: number
): ModelStatusKind {
  if (summary.healthy + summary.problem === 0) {
    return 'unknown'
  }
  if (summary.problem > 0) {
    return 'unavailable'
  }
  if (summary.healthy === total) {
    return 'healthy'
  }
  return 'degraded'
}

/**
 * 供应商卡片里的一个分组：标题行可点击折叠/展开，默认折叠。
 * 折叠时只留汇总行，展开才渲染模型状态表，长页面不必一次铺满。
 */
export function GroupStatusSection(props: { group: ModelStatusGroup }) {
  const { t } = useTranslation()
  const summary = summarizeGroup(props.group.models)
  const kind = groupStatusKind(summary, props.group.models.length)
  // 默认折叠：一个供应商下常有多个分组、每组又有多个模型，全展开会把整页拉得很长。
  // 折叠时只保留这行汇总（分组名、状态、模型数、可用/异常/无记录、最近检测），信息不丢。
  const [expanded, setExpanded] = useState(false)

  return (
    <section className='flex flex-col'>
      <button
        type='button'
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className={cn(
          // 左侧强调条始终占位（透明），展开时才着色，避免切换时横向跳动。
          'focus-visible:ring-ring/50 flex w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 border-l-2 px-2 py-1 text-left text-[11px] transition-colors focus-visible:ring-2 focus-visible:outline-none',
          expanded
            ? 'border-primary bg-muted/60'
            : 'hover:bg-muted/40 border-transparent'
        )}
      >
        <ChevronRight
          className={cn(
            'text-muted-foreground size-3 shrink-0 transition-transform',
            expanded && 'rotate-90'
          )}
          aria-hidden='true'
        />
        <span className='font-semibold'>{props.group.group}</span>
        <StatusBadge
          label={t(modelStatusLabelKey(kind))}
          variant={STATUS_VARIANT[kind]}
          copyable={false}
        />
        <span className='text-muted-foreground'>
          {t('Model Status: count', { count: props.group.models.length })}
        </span>
        <span>
          <span className='text-emerald-600 dark:text-emerald-400'>
            {t('Model Status: healthy count', { count: summary.healthy })}
          </span>
          {' · '}
          <span
            className={
              summary.problem > 0 ? 'text-destructive' : 'text-muted-foreground'
            }
          >
            {t('Model Status: problem count', { count: summary.problem })}
          </span>
          {' · '}
          <span className='text-muted-foreground'>
            {t('Model Status: no record count', { count: summary.noRecord })}
          </span>
        </span>
        <span className='text-muted-foreground ml-auto tabular-nums'>
          {summary.lastTs > 0
            ? t('Model Status: last check', { time: formatBucket(summary.lastTs) })
            : t('Model Status: never checked')}
        </span>
      </button>
      {expanded ? (
        <div className='px-2 pt-0.5 pb-1.5'>
          {props.group.models.length === 0 ? (
            // 分组存在但没有模型：保留区块，只在这里说明，
            // 否则用户会以为整个分组消失了。
            <p className='text-muted-foreground py-2 text-xs'>
              {t('Model Status: empty group')}
            </p>
          ) : (
        <StaticDataTable
          data={props.group.models}
          getRowKey={(model) => model.model}
          // 共享 TableBody 默认 [&>tr]:h-15（60px）、Table 默认 [&_td]:text-sm，
          // 这里按密度要求覆盖成本页的紧凑行高与小字号；字号用 ! 是因为
          // 两者特异性相同，只能靠 important 稳定压过共享样式。
          tableClassName='[&_tbody>tr]:h-auto [&_th]:h-auto [&_th]:px-1 [&_th]:py-1 [&_th]:text-[10px]! [&_td]:px-1 [&_td]:py-1 [&_td]:text-[11px]!'
          headerRowClassName={tableStyles.compactHeaderRow}
          columns={[
            {
              id: 'model',
              header: t('Model Status: model'),
              className: tableStyles.compactHeaderCell,
              cellClassName: cn('break-all font-mono text-[11px]', tableStyles.compactCell),
              cell: (model) => model.model,
            },
            {
              id: 'status',
              header: t('Model Status: status'),
              className: tableStyles.compactHeaderCell,
              cellClassName: tableStyles.compactCell,
              cell: (model) => {
                const kind = classifyModelStatus(model)
                return (
                  <StatusBadge
                    label={t(modelStatusLabelKey(kind))}
                    variant={STATUS_VARIANT[kind]}
                    copyable={false}
                  />
                )
              },
            },
            {
              id: 'successRate',
              header: t('Model Status: success rate'),
              className: cn(tableStyles.compactHeaderCell, 'w-14'),
              cellClassName: cn('tabular-nums', tableStyles.compactCell),
              cell: (model) =>
                model.request_count > 0
                  ? `${model.success_rate.toFixed(1)}%`
                  : '—',
            },
            {
              id: 'ttft',
              header: t('Model Status: first token'),
              className: cn(
                tableStyles.compactHeaderCell,
                'hidden @min-[560px]/vendor:table-cell'
              ),
              cellClassName: cn(
                'hidden tabular-nums @min-[560px]/vendor:table-cell',
                tableStyles.compactCell
              ),
              cell: (model) => formatDuration(model.avg_ttft_ms),
            },
            {
              id: 'latency',
              header: t('Model Status: avg latency'),
              className: cn(
                tableStyles.compactHeaderCell,
                'hidden @min-[560px]/vendor:table-cell'
              ),
              cellClassName: cn(
                'hidden tabular-nums @min-[560px]/vendor:table-cell',
                tableStyles.compactCell
              ),
              cell: (model) => formatDuration(model.avg_latency_ms),
            },
            {
              id: 'requests',
              header: t('Model Status: requests'),
              className: cn(tableStyles.compactHeaderCell, 'w-12'),
              cellClassName: cn('tabular-nums', tableStyles.compactCell),
              cell: (model) => model.request_count,
            },
            {
              id: 'lastCheck',
              header: t('Model Status: last check short'),
              className: tableStyles.compactHeaderCell,
              cellClassName: cn('tabular-nums', tableStyles.compactCell),
              cell: (model) =>
                model.last_bucket_ts > 0 ? (
                  formatBucket(model.last_bucket_ts)
                ) : (
                  <span className='text-muted-foreground'>
                    {t('Model Status: no record')}
                  </span>
                ),
            },
          ]}
        />
          )}
        </div>
      ) : null}
    </section>
  )
}
