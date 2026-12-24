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
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  StaticDataTable,
  staticDataTableClassNames as tableStyles,
} from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import dayjs from '@/lib/dayjs'
import { formatThroughput } from '@/features/performance-metrics/lib/format'
import { formatPlazaRatio } from '@/features/models-plaza/lib/format'
import { cn } from '@/lib/utils'

import {
  classifyModelStatus,
  modelStatusLabelKey,
  type ModelStatusKind,
} from '../lib/status'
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
  let insufficient = 0
  let lastTs = 0
  for (const model of models) {
    const kind = classifyModelStatus(model)
    if (kind === 'healthy') healthy += 1
    else if (kind === 'degraded' || kind === 'unavailable') problem += 1
    else if (kind === 'insufficient') insufficient += 1
    if (model.last_bucket_ts > lastTs) lastTs = model.last_bucket_ts
  }
  return { healthy, problem, insufficient, lastTs }
}

/** 分组仅汇总观测结果，个别模型异常不能推出整组不可用。 */
function groupStatusKind(
  summary: ReturnType<typeof summarizeGroup>,
  total: number
): ModelStatusKind {
  if (summary.problem > 0) return 'unavailable'
  if (summary.insufficient > 0) return 'insufficient'
  if (summary.healthy === 0 || summary.healthy < total) return 'unknown'
  return 'healthy'
}

/**
 * 供应商卡片里的一个分组：标题行可点击折叠/展开，默认折叠。
 * 折叠时只留汇总行，展开才渲染模型状态表，长页面不必一次铺满。
 */
export function GroupStatusSection(props: { group: ModelStatusGroup }) {
  const { t } = useTranslation()
  const summary = summarizeGroup(props.group.models)
  const kind = groupStatusKind(summary, props.group.models.length)
  const missing =
    props.group.models.length -
    summary.healthy -
    summary.problem -
    summary.insufficient
  let label = t(modelStatusLabelKey(kind))
  if (summary.problem > 0) {
    label = t('Model Status: problem count', { count: summary.problem })
  } else if (missing > 0 && summary.healthy > 0 && !summary.insufficient) {
    label = t('Model Status: no record count', { count: missing })
  }
  const [expanded, setExpanded] = useState(false)

  return (
    <section className='flex flex-col'>
      <Button
        variant='ghost'
        type='button'
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className={cn(
          // 左侧强调条始终占位（透明），展开时才着色，避免切换时横向跳动。
          'h-auto min-h-11 w-full flex-wrap justify-start gap-x-2 gap-y-1 rounded-none border-0 border-l-2 px-2.5 py-1.5 text-left text-xs whitespace-normal transition-colors duration-150 focus-visible:ring-inset motion-reduce:transition-none sm:min-h-9',
          expanded
            ? 'border-primary bg-primary/5 aria-expanded:bg-primary/5'
            : 'hover:bg-muted/40 border-transparent'
        )}
      >
        <ChevronRight
          className={cn(
            'text-muted-foreground size-3.5 shrink-0 motion-safe:transition-transform',
            expanded && 'rotate-90'
          )}
          aria-hidden='true'
        />
        <span className='min-w-0 font-semibold wrap-anywhere @min-[450px]/vendor:min-w-20'>
          {props.group.group}
        </span>
        <span
          className='text-muted-foreground text-[11px] font-normal tabular-nums'
          title={t('Ratio')}
        >
          {formatPlazaRatio(props.group.group_ratio ?? 1)}
        </span>
        <StatusBadge
          label={label}
          variant={STATUS_VARIANT[kind]}
          showDot
          copyable={false}
          className={cn(
            'text-foreground text-xs',
            summary.problem > 0 ? 'bg-destructive/10' : 'bg-muted'
          )}
        />
        <span className='text-muted-foreground'>
          {t('Model Status: count', { count: props.group.models.length })}
        </span>
        {props.group.avg_tps > 0 ? (
          <span className='text-muted-foreground text-[11px] font-normal tabular-nums'>
            {t('Model Status: group tps', {
              tps: formatThroughput(props.group.avg_tps),
            })}
          </span>
        ) : null}
        <span className='text-muted-foreground ml-auto text-[11px] font-normal tabular-nums'>
          {summary.lastTs > 0
            ? t('Model Status: last check', {
                time: formatBucket(summary.lastTs),
              })
            : t('Model Status: never checked')}
        </span>
      </Button>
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
              className={tableStyles.embeddedContainer}
              headerRowClassName={tableStyles.mutedHeaderRow}
              columns={[
                {
                  id: 'model',
                  header: t('Model Status: model'),
                  className: tableStyles.compactHeaderCell,
                  cellClassName: cn(
                    'max-w-0 font-mono text-[11px]',
                    tableStyles.compactCell
                  ),
                  cell: (model) => (
                    <span className='block wrap-anywhere whitespace-normal'>
                      <span>{model.model}</span>
                    </span>
                  ),
                },
                {
                  id: 'status',
                  header: t('Model Status: status'),
                  className: cn(tableStyles.compactHeaderCell, 'w-16'),
                  cellClassName: tableStyles.compactCell,
                  cell: (model) => {
                    const kind = classifyModelStatus(model)
                    return (
                      <StatusBadge
                        label={t(modelStatusLabelKey(kind))}
                        variant={STATUS_VARIANT[kind]}
                        showDot
                        className={cn(
                          'text-foreground',
                          kind === 'degraded' && 'bg-warning/15',
                          kind === 'unavailable' && 'bg-destructive/10'
                        )}
                        copyable={false}
                      />
                    )
                  },
                },
                {
                  id: 'successRate',
                  header: t('Model Status: success rate'),
                  className: cn(tableStyles.compactHeaderCellRight, 'w-14'),
                  cellClassName: cn(
                    'text-right tabular-nums',
                    tableStyles.compactCell
                  ),
                  cell: (model) =>
                    model.request_count > 0
                      ? `${model.success_rate.toFixed(1)}%`
                      : '—',
                },
                {
                  id: 'ttft',
                  header: t('Model Status: first token'),
                  className: cn(
                    tableStyles.compactHeaderCellRight,
                    'w-16'
                  ),
                  cellClassName: cn(
                    'text-right tabular-nums',
                    tableStyles.compactCell
                  ),
                  cell: (model) => formatDuration(model.avg_ttft_ms),
                },
                {
                  id: 'latency',
                  header: t('Model Status: avg latency'),
                  className: cn(
                    tableStyles.compactHeaderCellRight,
                    'w-16'
                  ),
                  cellClassName: cn(
                    'text-right tabular-nums',
                    tableStyles.compactCell
                  ),
                  cell: (model) => formatDuration(model.avg_latency_ms),
                },
                {
                  id: 'tps',
                  header: t('Model Status: tps'),
                  className: cn(tableStyles.compactHeaderCellRight, 'w-16'),
                  cellClassName: cn(
                    'text-right tabular-nums',
                    tableStyles.compactCell
                  ),
                  cell: (model) => formatThroughput(model.avg_tps),
                },
                {
                  id: 'lastCheck',
                  header: t('Model Status: last check short'),
                  className: cn(tableStyles.compactHeaderCellRight, 'w-20'),
                  cellClassName: cn(
                    'text-right tabular-nums',
                    tableStyles.compactCell
                  ),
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
