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
import { useQuery } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { LoadingState } from '@/components/loading-state'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { formatTimeStr } from '@/lib/format'

import { getModelStatus } from './api'
import {
  ModelStatusToolbar,
  RefreshControls,
} from './components/model-status-toolbar'
import { SummaryCards } from './components/summary-cards'
import { VendorStatusCard } from './components/vendor-status-card'
import {
  ALL_GROUPS_VALUE,
  DEFAULT_AUTO_REFRESH_MS,
  DEFAULT_WINDOW_HOURS,
  UNASSIGNED_VENDOR,
} from './constants'
import { classifyModelStatus } from './lib/status'
import type { ModelStatusGroup, ModelStatusVendor } from './types'

/** 模型名是否命中搜索词（大小写不敏感的子串匹配）。 */
function matchesSearch(model: string, query: string): boolean {
  if (query === '') return true
  return model.toLowerCase().includes(query)
}

/**
 * 按搜索词与分组筛掉模型，再自下而上重建 供应商 → 分组 结构。
 *
 * 被裁空的分组、供应商直接不出现，这样「筛选后无结果」和「本来就没有数据」
 * 是两种不同的界面状态。分组筛选用的值是 `供应商\x00分组`，因为同一个分组名
 * 可能同时挂在不同供应商下，只按分组名筛会把它们混在一起。
 */
function applyFilters(
  vendors: ModelStatusVendor[],
  groupValue: string,
  search: string
): ModelStatusVendor[] {
  const query = search.trim().toLowerCase()
  const filtered: ModelStatusVendor[] = []
  for (const vendor of vendors) {
    const groups: ModelStatusGroup[] = []
    for (const group of vendor.groups) {
      const key = `${vendor.vendor}\x00${group.group}`
      if (groupValue !== ALL_GROUPS_VALUE && key !== groupValue) {
        continue
      }
      const models = group.models.filter((model) =>
        matchesSearch(model.model, query)
      )
      if (query !== '' && models.length === 0) {
        continue
      }
      groups.push({
        group: group.group,
        group_ratio: group.group_ratio,
        avg_tps: group.avg_tps,
        models,
      })
    }
    if (groups.length > 0) {
      filtered.push({ vendor: vendor.vendor, groups })
    }
  }
  return filtered
}

export function ModelStatus() {
  const { t } = useTranslation()

  const [windowHours, setWindowHours] = useState<number>(DEFAULT_WINDOW_HOURS)
  const [autoRefreshMs, setAutoRefreshMs] = useState<number>(
    DEFAULT_AUTO_REFRESH_MS
  )
  const [search, setSearch] = useState('')
  const [groupValue, setGroupValue] = useState<string>(ALL_GROUPS_VALUE)

  // 用 react-query 管数据：切换时间窗就是换 queryKey，自动刷新就是 refetchInterval。
  // 请求序列、并发去重与「旧结果不覆盖新结果」都由它负责，页面不用手写定时器和序号。
  const query = useQuery({
    queryKey: ['model-status', windowHours],
    queryFn: ({ signal }) => getModelStatus(windowHours, signal),
    // 数据按小时桶聚合、每 5 分钟才落库，30 秒内重复打开不必重新请求。
    staleTime: 30_000,
    refetchInterval: autoRefreshMs > 0 ? autoRefreshMs : false,
    // 自动刷新时不闪骨架：只有第一次没有数据时才显示加载态。
    placeholderData: (previous) => previous,
    // 失败提示由本页自己的 ErrorState 与顶部 Alert 承担，避免同时弹 toast。
    meta: { errorToast: false },
    retry: false,
  })

  const data = query.data

  const groupOptions = useMemo(() => {
    if (!data) {
      return []
    }
    return data.vendors.flatMap((vendor) => {
      const vendorLabel =
        vendor.vendor === UNASSIGNED_VENDOR
          ? t('Model Status: unassigned vendor')
          : vendor.vendor
      return vendor.groups.map((group) => ({
        value: `${vendor.vendor}\x00${group.group}`,
        label: `${vendorLabel} / ${group.group}`,
      }))
    })
  }, [data, t])

  const visibleVendors = useMemo(
    () => (data ? applyFilters(data.vendors, groupValue, search) : []),
    [data, groupValue, search]
  )

  // 汇总与下方分组共享筛选结果，同名模型在不同组分别计数。
  const summary = useMemo(() => {
    let groupCount = 0
    let healthyCount = 0
    let problemCount = 0
    let noRecordCount = 0
    for (const vendor of visibleVendors) {
      groupCount += vendor.groups.length
      for (const group of vendor.groups) {
        for (const model of group.models) {
          const kind = classifyModelStatus(model)
          if (kind === 'healthy') {
            healthyCount += 1
          } else if (kind === 'degraded' || kind === 'unavailable') {
            problemCount += 1
          } else {
            noRecordCount += 1
          }
        }
      }
    }
    return { groupCount, healthyCount, problemCount, noRecordCount }
  }, [visibleVendors])

  const isFiltering = search.trim() !== '' || groupValue !== ALL_GROUPS_VALUE
  // placeholderData 保留旧数据，所以「首次无数据」和「后台刷新中」要分开判断。
  const firstLoad = query.isPending && !data
  const refreshing = query.isFetching && !firstLoad

  function renderContent() {
    if (firstLoad) {
      return <LoadingState message={t('Model Status: loading')} />
    }
    if (query.isError && !data) {
      return (
        <ErrorState
          title={t('Model Status: load failed')}
          description={query.error?.message}
          onRetry={() => void query.refetch()}
        />
      )
    }
    if (!data) {
      return null
    }
    if (!data.metrics_enabled) {
      return (
        <EmptyState
          title={t('Model Status: metrics disabled')}
          description={t('Model Status: metrics disabled hint')}
        />
      )
    }
    if (data.vendors.length === 0) {
      return (
        <EmptyState
          title={t('Model Status: no groups')}
          description={t('Model Status: no groups hint')}
        />
      )
    }
    if (visibleVendors.length === 0) {
      return (
        <EmptyState
          title={t('Model Status: no matches')}
          description={t('Model Status: no matches hint')}
          action={
            isFiltering ? (
              <Button
                variant='outline'
                size='sm'
                onClick={() => {
                  setSearch('')
                  setGroupValue(ALL_GROUPS_VALUE)
                }}
              >
                {t('Model Status: clear filters')}
              </Button>
            ) : undefined
          }
        />
      )
    }
    return (
      // 供应商卡片按列瀑布流排布（窄屏单列，xl 起两列）：每张卡片按自身内容
      // 高度顺次落入列中，不会被同一行的最高卡片拉出空白、把后续分组挤到下面。
      // 两列从 xl（1280）开始：lg 宽度下两列只有约 377px，模型表会横向溢出。
      <div
        className={
          visibleVendors.length > 1 ? 'gap-x-2 xl:columns-2' : 'min-w-0'
        }
      >
        {visibleVendors.map((vendor) => (
          <VendorStatusCard key={vendor.vendor} vendor={vendor} />
        ))}
      </div>
    )
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Model Status')}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <RefreshControls
          refreshing={refreshing}
          onRefresh={() => void query.refetch()}
          updatedAt={query.dataUpdatedAt}
          updatedAtText={
            query.dataUpdatedAt > 0
              ? formatTimeStr(new Date(query.dataUpdatedAt))
              : ''
          }
        />
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='@container/status flex min-w-0 flex-col gap-2.5 pb-3'>
          <ModelStatusToolbar
            search={search}
            onSearchChange={setSearch}
            groupValue={groupValue}
            groupOptions={groupOptions}
            onGroupChange={setGroupValue}
            windowHours={windowHours}
            onWindowChange={setWindowHours}
            autoRefreshMs={autoRefreshMs}
            onAutoRefreshChange={setAutoRefreshMs}
          />
          {query.isError && data ? (
            <Alert variant='destructive' className='px-2.5 py-1.5'>
              <AlertDescription className='text-[11px] leading-relaxed'>
                {t('Model Status: refresh failed', {
                  message: query.error?.message ?? '',
                })}
              </AlertDescription>
            </Alert>
          ) : null}

          {data?.metrics_enabled ? <SummaryCards {...summary} /> : null}
          <p className='text-muted-foreground flex items-start gap-1.5 text-xs leading-5'>
            <Info className='mt-0.5 size-3.5 shrink-0' aria-hidden='true' />
            {t('Model Status: read only hint')}
          </p>

          {renderContent()}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
