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
import { Boxes } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout/components/section-page-layout'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ModelDetailsDrawer } from '@/features/pricing/components/model-details'
import { SearchBar } from '@/features/pricing/components/search-bar'
import { toIntlLocale } from '@/i18n/languages'
import {
  getServerErrorMessage,
  translateServerText,
} from '@/lib/server-error-message'

import { ChannelDetailsSheet } from './components/channel-details-sheet'
import { ModelsPlazaCard } from './components/models-plaza-card'
import { PlazaFilters } from './components/plaza-filters'
import { useModelsPlazaData } from './hooks/use-models-plaza-data'
import {
  collectGroupNames,
  filterModels,
  groupModelCount,
  groupsForVendor,
  listVendors,
  resolveGroupForVendor,
  resolveSelection,
  sortModelsForDisplay,
  toPerfMap,
  toPlazaModels,
  vendorModelCount,
} from './lib/plaza'
import type { PlazaViewMode } from './types'

export type ModelsPlazaProps = {
  /** Vendor name from the URL (`?v=`), if any. */
  initialVendor?: string
  /** Group name from the URL (`?g=`), if any. */
  initialGroup?: string
  /** Called when the effective vendor/group selection changes, so the route can mirror it into the URL. */
  onSelectionChange?: (vendor: string, group: string) => void
}

function ModelsPlazaSkeleton() {
  const { t } = useTranslation()
  return (
    <div className='flex flex-col gap-4' aria-busy='true'>
      <span className='sr-only'>{t('Loading...')}</span>
      <Skeleton className='h-24 w-full rounded-xl' />
      <div className='flex flex-wrap gap-2'>
        <Skeleton className='h-10 w-full max-w-sm' />
        <Skeleton className='h-8 w-40' />
      </div>
      <div className='grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr))]'>
        {['a', 'b', 'c', 'd', 'e', 'f'].map((key) => (
          <Skeleton key={key} className='h-64 rounded-xl' />
        ))}
      </div>
    </div>
  )
}

/**
 * Authenticated in-app model plaza: vendor and group filters, free-text search,
 * price and 24h performance views per model, channel details drawer and full
 * model details drawer.
 */
export function ModelsPlaza(props: ModelsPlazaProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const {
    pricing,
    isLoading,
    error,
    refetch,
    perfModels,
    priceRate,
    usdExchangeRate,
  } = useModelsPlazaData()

  const propSelectionKey = `${props.initialVendor ?? ''}\u0000${props.initialGroup ?? ''}`
  const [localSelection, setLocalSelection] = useState({
    base: propSelectionKey,
    vendor: props.initialVendor ?? '',
    group: props.initialGroup ?? '',
  })
  const vendorState =
    localSelection.base === propSelectionKey
      ? localSelection.vendor
      : (props.initialVendor ?? '')
  const groupState =
    localSelection.base === propSelectionKey
      ? localSelection.group
      : (props.initialGroup ?? '')
  const [query, setQuery] = useState('')
  const [viewMode, setViewMode] = useState<PlazaViewMode>('price')
  const [cardViews, setCardViews] = useState<Record<string, PlazaViewMode>>({})
  const [condByModel, setCondByModel] = useState<Record<string, number>>({})
  const [channelModelName, setChannelModelName] = useState<string | null>(null)
  const [detailModelName, setDetailModelName] = useState<string | null>(null)

  const onSelectionChange = props.onSelectionChange

  const models = useMemo(
    () => toPlazaModels(pricing, t('Other')),
    [pricing, t]
  )
  const groupRatio = useMemo(
    () => pricing?.group_ratio ?? {},
    [pricing?.group_ratio]
  )
  const groups = useMemo(
    () => collectGroupNames(models, groupRatio),
    [models, groupRatio]
  )
  const vendors = useMemo(() => listVendors(models, locale), [models, locale])
  const perfMap = useMemo(() => toPerfMap(perfModels), [perfModels])

  const selection = useMemo(
    () =>
      resolveSelection(models, groups, vendorState, groupState, locale),
    [models, groups, vendorState, groupState, locale]
  )

  useEffect(() => {
    if (!onSelectionChange) return
    if (isLoading || !models.length) return
    if (
      selection.vendor !== (props.initialVendor ?? '') ||
      selection.group !== (props.initialGroup ?? '')
    ) {
      onSelectionChange(selection.vendor, selection.group)
    }
  }, [
    onSelectionChange,
    props.initialVendor,
    props.initialGroup,
    selection.vendor,
    selection.group,
    isLoading,
    models.length,
  ])

  const usableGroupRaw = pricing?.usable_group as unknown
  const groupLabel = useCallback(
    (group: string) => {
      const raw =
        usableGroupRaw && typeof usableGroupRaw === 'object'
          ? (usableGroupRaw as Record<string, unknown>)[group]
          : undefined
      let text = ''
      if (typeof raw === 'string') text = raw
      else if (
        raw &&
        typeof raw === 'object' &&
        typeof (raw as { desc?: unknown }).desc === 'string'
      ) {
        text = (raw as { desc: string }).desc
      }
      return text ? translateServerText(t, text) : group
    },
    [usableGroupRaw, t]
  )

  const availableGroups = useMemo(
    () => groupsForVendor(models, groups, selection.vendor),
    [models, groups, selection.vendor]
  )

  const visibleModels = useMemo(() => {
    const filtered = filterModels(models, {
      group: selection.group,
      vendor: selection.vendor,
      query,
      groupLabel,
    })
    return sortModelsForDisplay(filtered, vendors, locale)
  }, [models, selection.group, selection.vendor, query, groupLabel, vendors, locale])

  const handleVendorChange = useCallback(
    (nextVendor: string) => {
      const nextGroup = resolveGroupForVendor(
        models,
        groups,
        nextVendor,
        selection.group
      )
      setLocalSelection({
        base: propSelectionKey,
        vendor: nextVendor,
        group: nextGroup,
      })
      onSelectionChange?.(nextVendor, nextGroup)
    },
    [models, groups, selection.group, propSelectionKey, onSelectionChange]
  )

  const handleGroupChange = useCallback(
    (nextGroup: string) => {
      setLocalSelection({
        base: propSelectionKey,
        vendor: selection.vendor,
        group: nextGroup,
      })
      onSelectionChange?.(selection.vendor, nextGroup)
    },
    [selection.vendor, propSelectionKey, onSelectionChange]
  )

  const handleGlobalViewChange = useCallback((next: PlazaViewMode) => {
    setViewMode(next)
    setCardViews({})
  }, [])

  const handleCardViewChange = useCallback(
    (modelName: string, next: PlazaViewMode) => {
      setCardViews((prev) => ({ ...prev, [modelName]: next }))
    },
    []
  )

  const handleCondChange = useCallback((modelName: string, index: number) => {
    setCondByModel((prev) => ({ ...prev, [modelName]: index }))
  }, [])

  const handleOpenChannels = useCallback((modelName: string) => {
    setChannelModelName(modelName)
  }, [])

  const handleOpenDetails = useCallback((modelName: string) => {
    setDetailModelName(modelName)
  }, [])

  const channelModel = useMemo(
    () =>
      channelModelName
        ? (models.find((model) => model.model_name === channelModelName) ?? null)
        : null,
    [models, channelModelName]
  )
  const detailModel = useMemo(
    () =>
      detailModelName
        ? (models.find((model) => model.model_name === detailModelName) ?? null)
        : null,
    [models, detailModelName]
  )

  const hint = selection.vendor
    ? t(
        'Current vendor: {{vendor}} · {{models}} models · {{groups}} groups',
        {
          vendor: selection.vendor,
          models: vendorModelCount(models, selection.vendor),
          groups: availableGroups.length,
        }
      )
    : ''

  let content: ReactNode
  if (isLoading) {
    content = <ModelsPlazaSkeleton />
  } else if (error) {
    content = (
      <ErrorState
        title={t('Failed to load')}
        description={getServerErrorMessage(error, t('Request failed'))}
        onRetry={() => {
          void refetch()
        }}
      />
    )
  } else if (!models.length) {
    content = <EmptyState icon={Boxes} title={t('No models found')} />
  } else {
    content = (
      <div className='flex flex-col'>
        <PlazaFilters
          vendors={vendors}
          vendor={selection.vendor}
          onVendorChange={handleVendorChange}
          groups={availableGroups}
          group={selection.group}
          onGroupChange={handleGroupChange}
          groupRatio={groupRatio}
          groupLabel={groupLabel}
          groupCount={(group) =>
            groupModelCount(models, selection.vendor, group)
          }
          hint={hint}
        />

        <div className='mb-4 flex flex-wrap items-center gap-2.5'>
          <SearchBar
            value={query}
            onChange={setQuery}
            onClear={() => setQuery('')}
            placeholder={t('Search models')}
            className='w-full max-w-sm flex-1'
          />
          <div
            role='group'
            aria-label={t('View')}
            className='bg-muted inline-flex rounded-lg p-0.5'
          >
            <Button
              type='button'
              size='xs'
              variant={viewMode === 'price' ? 'secondary' : 'ghost'}
              aria-pressed={viewMode === 'price'}
              className='h-7 px-2.5 text-xs'
              onClick={() => handleGlobalViewChange('price')}
            >
              {t('Price view')}
            </Button>
            <Button
              type='button'
              size='xs'
              variant={viewMode === 'perf' ? 'secondary' : 'ghost'}
              aria-pressed={viewMode === 'perf'}
              className='h-7 px-2.5 text-xs'
              onClick={() => handleGlobalViewChange('perf')}
            >
              {t('Performance view')}
            </Button>
          </div>
          <span className='text-muted-foreground ms-auto text-xs tabular-nums'>
            {visibleModels.length
              ? t('{{count}} models', { count: visibleModels.length })
              : t('No results')}
          </span>
        </div>

        {visibleModels.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title={t('No models found')}
            description={
              query.trim()
                ? t('No models match your search')
                : t('No models available in the current group ({{group}})', {
                    group: groupLabel(selection.group),
                  })
            }
            action={
              query.trim() ? (
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => setQuery('')}
                >
                  {t('Clear search')}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className='grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr))]'>
            {visibleModels.map((model) => (
              <ModelsPlazaCard
                key={model.model_name}
                model={model}
                groupRatio={groupRatio}
                groupOrder={groups}
                selectedGroup={selection.group}
                groupLabel={groupLabel}
                perf={perfMap}
                view={cardViews[model.model_name] ?? viewMode}
                condIndex={condByModel[model.model_name] ?? 0}
                onCondIndexChange={(index) =>
                  handleCondChange(model.model_name, index)
                }
                onViewChange={(next) =>
                  handleCardViewChange(model.model_name, next)
                }
                onOpenChannels={handleOpenChannels}
                onOpenDetails={handleOpenDetails}
              />
            ))}
          </div>
        )}

        <footer className='text-muted-foreground border-border/60 mt-6 flex flex-col gap-1 border-t pt-4 text-[11px] leading-relaxed'>
          <p>
            {t(
              'Prices are per million tokens; image and video pricing is billed per image or per second. Token-based models show input, output and cache read prices; models without a cache price show — for that item, and image/video models have no cache concept.'
            )}
          </p>
          <p>
            {t(
              'Each card lists prices for every group separately without merging or omission; the actual price is the official price under that condition multiplied by the group ratio.'
            )}
          </p>
          <p>
            {t(
              'Multi-tier prices switch by tabs in a fixed order: standard price → time slot → input threshold → specification → per request, named as condition type + condition value.'
            )}
          </p>
          <p>
            {t(
              'Cards are ordered by vendor order (same as the vendor tabs) then model name, and do not change with price ranking or tab selection.'
            )}
          </p>
          <p>
            {t(
              'Performance metrics (success rate, time to first token TTFT, average latency, TPS) use the last 24 hours from /api/perf-metrics/summary; when the API returns group or channel details they follow the selected group and appear in the drawer; otherwise site-wide model aggregates are shown with — for missing fields.'
            )}
          </p>
        </footer>
      </div>
    )
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Model Square')}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        {!isLoading && !error && pricing ? (
          <span className='text-muted-foreground text-xs tabular-nums'>
            {t('{{count}} models', { count: models.length })} ·{' '}
            {t('{{count}} vendors', { count: vendors.length })}
          </span>
        ) : null}
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        {content}
        <ChannelDetailsSheet
          model={channelModel}
          group={selection.group}
          perf={perfMap}
          onOpenChange={(open) => {
            if (!open) setChannelModelName(null)
          }}
        />
        {detailModel && pricing ? (
          <ModelDetailsDrawer
            open={Boolean(detailModel)}
            onOpenChange={(open) => {
              if (!open) setDetailModelName(null)
            }}
            model={detailModel}
            groupRatio={groupRatio}
            usableGroup={pricing.usable_group ?? {}}
            endpointMap={
              (pricing.supported_endpoint ?? {}) as unknown as Record<
                string,
                { path?: string; method?: string }
              >
            }
            autoGroups={pricing.auto_groups ?? []}
            priceRate={priceRate}
            usdExchangeRate={usdExchangeRate}
            tokenUnit='M'
            showRechargePrice={false}
          />
        ) : null}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
