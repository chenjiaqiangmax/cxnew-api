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
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'

import {
  formatPlazaMoney,
  formatPlazaMs,
  formatPlazaRate,
  formatPlazaRatio,
  formatPlazaTps,
  plazaRateClassName,
} from '../lib/format'
import { perfFor } from '../lib/plaza'
import { condCell, modelConds } from '../lib/pricing-expr'
import type { PlazaModel, PlazaPerfMap, PlazaViewMode } from '../types'

type ModelsPlazaCardProps = {
  model: PlazaModel
  groupRatio: Record<string, number>
  groupOrder: string[]
  selectedGroup: string
  groupLabel: (group: string) => string
  perf: PlazaPerfMap
  view: PlazaViewMode
  condIndex: number
  onCondIndexChange: (index: number) => void
  onViewChange: (view: PlazaViewMode) => void
  onOpenChannels: (modelName: string) => void
  onOpenDetails: (modelName: string) => void
}

function MetricCell(props: { label: string; value: string; tone?: string }) {
  return (
    <span className='bg-muted/60 flex items-baseline justify-between gap-2 rounded-md px-2.5 py-1.5'>
      <span className='text-muted-foreground text-[10.5px]'>{props.label}</span>
      <b className={cn('text-xs tabular-nums', props.tone)}>{props.value}</b>
    </span>
  )
}

/** A single model card: official prices with condition tabs and per-group rows, or 24h metrics. */
export function ModelsPlazaCard(props: ModelsPlazaCardProps) {
  const { t } = useTranslation()
  const model = props.model
  const conds = modelConds(model, t)
  const ci = Math.min(Math.max(props.condIndex, 0), Math.max(conds.length - 1, 0))
  const sel = conds[ci]
  const groupPerf = perfFor(props.perf, model.model_name, props.selectedGroup)
  const scopeLabel =
    groupPerf.scoped === 'group'
      ? t('Last 24h group data')
      : t('Last 24h site average')

  const groups = useMemo(() => {
    const order = new Map(props.groupOrder.map((g, i) => [g, i]))
    return [...model.groups].sort(
      (a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999)
    )
  }, [model.groups, props.groupOrder])

  const isToken = sel?.kind === 'token'
  const gridCols = isToken
    ? 'grid-cols-[minmax(0,1fr)_38px_50px_50px_56px] sm:grid-cols-[minmax(0,1fr)_44px_58px_58px_62px]'
    : 'grid-cols-[minmax(0,1fr)_38px_minmax(0,1.4fr)] sm:grid-cols-[minmax(0,1fr)_44px_minmax(0,1.4fr)]'
  const gName = props.groupLabel

  const officialCell = condCell(sel, 1, t)

  return (
    <Card
      size='sm'
      className='gap-3 px-4 py-4 transition-shadow hover:shadow-md'
    >
      <div className='flex items-start gap-2'>
        <div className='min-w-0 flex-1'>
          <Button
            type='button'
            variant='link'
            className='h-auto max-w-full justify-start p-0 text-left text-sm font-semibold break-all whitespace-normal'
            title={t('Model details')}
            onClick={() => props.onOpenDetails(model.model_name)}
          >
            {model.model_name}
          </Button>
          <div className='mt-1.5 flex flex-wrap items-center gap-1'>
            <Badge variant='outline'>{model.vendor}</Badge>
            {(model.supported_endpoint_types ?? []).slice(0, 3).map((ep) => (
              <Badge key={ep} variant='secondary'>
                {ep}
              </Badge>
            ))}
          </div>
        </div>
        <div className='flex shrink-0 flex-wrap items-center justify-end gap-1.5'>
          <div
            role='group'
            aria-label={t('View')}
            className='bg-muted inline-flex rounded-md p-0.5'
          >
            <Button
              type='button'
              size='xs'
              variant={props.view === 'price' ? 'secondary' : 'ghost'}
              aria-pressed={props.view === 'price'}
              className='h-6 rounded px-2 text-xs'
              onClick={() => props.onViewChange('price')}
            >
              {t('Price')}
            </Button>
            <Button
              type='button'
              size='xs'
              variant={props.view === 'perf' ? 'secondary' : 'ghost'}
              aria-pressed={props.view === 'perf'}
              className='h-6 rounded px-2 text-xs'
              onClick={() => props.onViewChange('perf')}
            >
              {t('Performance')}
            </Button>
          </div>
          <Button
            type='button'
            size='xs'
            variant='outline'
            className='h-6 rounded-md px-2 text-xs'
            title={t('Channel details')}
            onClick={() => props.onOpenChannels(model.model_name)}
          >
            {t('Channel')}
          </Button>
        </div>
      </div>

      {props.view === 'perf' ? (
        <div className='flex flex-col gap-2'>
          <div className='bg-muted/60 text-muted-foreground flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md px-2.5 py-1.5 text-[11px]'>
            <span>
              {t('Metric scope')}: <b className='text-foreground'>{scopeLabel}</b>
            </span>
            <span>{t('Click a group row to view channel details')}</span>
          </div>
          <div className='flex flex-col gap-0.5'>
            <div
              className={cn(
                'text-muted-foreground grid items-center gap-1.5 px-2 pb-1 text-[10px] font-medium',
                'grid-cols-[minmax(0,1.2fr)_repeat(4,minmax(0,1fr))]'
              )}
            >
              <span>{t('Group')}</span>
              <span className='text-right'>{t('Success rate')}</span>
              <span className='text-right'>{t('TTFT')}</span>
              <span className='text-right'>{t('Latency')}</span>
              <span className='text-right'>{t('TPS')}</span>
            </div>
            {groups.map((group) => {
              const p = perfFor(props.perf, model.model_name, group)
              return (
                <Button
                  key={group}
                  type='button'
                  variant='ghost'
                  size='xs'
                  className={cn(
                    'grid h-auto w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs font-normal',
                    'grid-cols-[minmax(0,1.2fr)_repeat(4,minmax(0,1fr))]',
                    group === props.selectedGroup &&
                      'bg-primary/5 hover:bg-primary/10'
                  )}
                  title={t('Click a group row to view channel details')}
                  onClick={() => props.onOpenChannels(model.model_name)}
                >
                  <span className='truncate font-medium'>{gName(group)}</span>
                  <span
                    className={cn(
                      'text-right tabular-nums',
                      plazaRateClassName(p.success_rate)
                    )}
                  >
                    {formatPlazaRate(p.success_rate)}
                  </span>
                  <span className='text-right tabular-nums'>
                    {formatPlazaMs(p.avg_ttft_ms)}
                  </span>
                  <span className='text-right tabular-nums'>
                    {formatPlazaMs(p.avg_latency_ms)}
                  </span>
                  <span className='text-right tabular-nums'>
                    {formatPlazaTps(p.avg_tps, true)}
                  </span>
                </Button>
              )
            })}
          </div>
        </div>
      ) : (
        <div className='flex flex-col gap-2'>
          <div className='bg-muted/60 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-2.5 py-1.5 text-xs'>
            <Badge variant='outline' className='h-4 px-1.5 text-[10px]'>
              {t('Official price')}
            </Badge>
            {conds.length > 1 && sel && (
              <span className='bg-primary/10 text-primary rounded px-1.5 py-0.5 text-[10px] font-medium'>
                {sel.label}
              </span>
            )}
            {officialCell.text ? (
              <span>
                <b>{officialCell.text}</b>
              </span>
            ) : (
              <>
                <span>
                  {t('Input')}{' '}
                  <b>{formatPlazaMoney(officialCell.in)}</b>
                </span>
                <span>
                  {t('Output')}{' '}
                  <b>
                    {officialCell.out
                      ? formatPlazaMoney(officialCell.out)
                      : '—'}
                  </b>
                </span>
                {officialCell.cR && (
                  <span>
                    {t('Cache Read')}{' '}
                    <b>{formatPlazaMoney(officialCell.cR)}</b>
                  </span>
                )}
              </>
            )}
            <span className='text-muted-foreground ms-auto text-[10px]'>
              {t('Group ratio not included')}
            </span>
          </div>

          {conds.length > 1 && (
            <div
              className='hover-scrollbar border-border/70 flex gap-1 overflow-x-auto border-b pb-1'
              role='tablist'
              aria-label={t('Price')}
            >
              {conds.map((cond, index) => (
                <Button
                  key={cond.key}
                  type='button'
                  variant='ghost'
                  size='xs'
                  role='tab'
                  aria-selected={index === ci}
                  aria-pressed={index === ci}
                  title={cond.label}
                  className={cn(
                    'h-auto shrink-0 rounded-none border-b-2 px-2 py-1 text-xs font-normal whitespace-nowrap',
                    index === ci
                      ? 'border-primary text-primary hover:text-primary'
                      : 'text-muted-foreground hover:text-foreground border-transparent'
                  )}
                  onClick={() => props.onCondIndexChange(index)}
                >
                  {cond.label}
                  {cond.mult && cond.mult !== 1 && (
                    <span className='text-warning ms-1'>
                      ×{Math.round(cond.mult * 1000) / 1000}
                    </span>
                  )}
                </Button>
              ))}
            </div>
          )}

          <div className='flex flex-col gap-0.5'>
            <div
              className={cn(
                'text-muted-foreground border-border/60 grid items-center gap-1.5 border-b px-2 pb-1 text-[10px] font-medium',
                gridCols
              )}
            >
              <span>{t('Group')}</span>
              <span className='text-right'>{t('Ratio')}</span>
              {isToken ? (
                <>
                  <span className='text-right'>{t('Input')}</span>
                  <span className='text-right'>{t('Output')}</span>
                  <span className='text-right'>{t('Cache Read')}</span>
                </>
              ) : (
                <span className='text-right'>{t('Price')}</span>
              )}
            </div>
            {groups.map((group) => {
              const ratio = props.groupRatio[group] ?? 1
              const cell = condCell(sel, ratio, t)
              const main = group === props.selectedGroup
              return (
                <div
                  key={group}
                  className={cn(
                    'grid items-center gap-1.5 rounded-md px-2 py-1 text-xs',
                    gridCols,
                    main && 'bg-primary/5'
                  )}
                  title={`${gName(group)}｜${formatPlazaRatio(ratio)}`}
                >
                  <span
                    className={cn(
                      'truncate',
                      main ? 'text-primary font-semibold' : 'text-foreground'
                    )}
                  >
                    {gName(group)}
                  </span>
                  <span
                    className={cn(
                      'text-right tabular-nums',
                      main && 'text-primary font-semibold',
                      ratio < 1 && 'text-warning'
                    )}
                  >
                    {formatPlazaRatio(ratio)}
                  </span>
                  {isToken ? (
                    <>
                      <span className='text-right tabular-nums'>
                        {formatPlazaMoney(cell.in)}
                      </span>
                      <span className='text-right tabular-nums'>
                        {cell.out ? formatPlazaMoney(cell.out) : '—'}
                      </span>
                      <span className='text-right tabular-nums'>
                        {cell.cR ? formatPlazaMoney(cell.cR) : '—'}
                      </span>
                    </>
                  ) : (
                    <span className='truncate text-right tabular-nums'>
                      {cell.text || '—'}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className='border-border/60 mt-auto border-t pt-2.5'>
        <div className='text-muted-foreground mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10.5px]'>
          <span className='text-foreground/80 truncate font-medium'>
            {gName(props.selectedGroup)} · {scopeLabel}
          </span>
          <span className='flex shrink-0 items-center gap-2'>
            <Button
              type='button'
              variant='link'
              size='xs'
              className='text-primary h-auto p-0 text-[11px]'
              onClick={() => props.onOpenChannels(model.model_name)}
            >
              {t('Channel details')} ›
            </Button>
            <Button
              type='button'
              variant='link'
              size='xs'
              className='text-primary h-auto p-0 text-[11px]'
              onClick={() => props.onOpenDetails(model.model_name)}
            >
              {t('Details')} ›
            </Button>
          </span>
        </div>
        <div className='grid grid-cols-2 gap-1.5'>
          <MetricCell
            label={t('Success rate')}
            value={formatPlazaRate(groupPerf.success_rate)}
            tone={plazaRateClassName(groupPerf.success_rate)}
          />
          <MetricCell
            label={t('TTFT')}
            value={formatPlazaMs(groupPerf.avg_ttft_ms)}
          />
          <MetricCell
            label={t('Average latency')}
            value={formatPlazaMs(groupPerf.avg_latency_ms)}
          />
          <MetricCell
            label={t('TPS')}
            value={formatPlazaTps(groupPerf.avg_tps)}
          />
        </div>
      </div>
    </Card>
  )
}
