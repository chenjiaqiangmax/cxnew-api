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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { sideDrawerContentClassName } from '@/components/drawer-layout'
import { cn } from '@/lib/utils'

import {
  formatPlazaMs,
  formatPlazaRate,
  formatPlazaTps,
  plazaRateClassName,
} from '../lib/format'
import { allChannelsFor, perfFor } from '../lib/plaza'
import type { PlazaModel, PlazaPerfChannel, PlazaPerfMap } from '../types'

type ChannelDetailsSheetProps = {
  model: PlazaModel | null
  group: string
  perf: PlazaPerfMap
  onOpenChange: (open: boolean) => void
}

function Kpi(props: { label: string; value: string; tone?: string }) {
  return (
    <div className='bg-muted/60 flex flex-col gap-1 rounded-lg px-2.5 py-2'>
      <span className='text-muted-foreground text-[11px]'>{props.label}</span>
      <span className={cn('text-sm font-semibold tabular-nums', props.tone)}>
        {props.value}
      </span>
    </div>
  )
}

function channelLabel(channel: PlazaPerfChannel, index: number, t: (k: string, o?: Record<string, unknown>) => string): string {
  return (
    channel.channel_name ??
    channel.name ??
    t('Route {{index}}', { index: index + 1 })
  )
}

/** Right-hand drawer with the selected model's 24h summary and per-channel metrics. */
export function ChannelDetailsSheet(props: ChannelDetailsSheetProps) {
  const { t } = useTranslation()
  const model = props.model
  const channels = useMemo(
    () => (model ? allChannelsFor(props.perf, model.model_name) : []),
    [model, props.perf]
  )
  const channelRows = useMemo(() => {
    const seen = new Map<string, number>()
    return channels.map((channel) => {
      const base = String(
        channel.channel_id ?? channel.id ?? channel.name ?? 'route'
      )
      const count = seen.get(base) ?? 0
      seen.set(base, count + 1)
      return { key: count ? `${base}#${count}` : base, channel }
    })
  }, [channels])
  if (!model) return null
  const summary = perfFor(props.perf, model.model_name, props.group)

  return (
    <Sheet open={Boolean(model)} onOpenChange={props.onOpenChange}>
      <SheetContent
        side='right'
        className={sideDrawerContentClassName('sm:max-w-[580px]')}
      >
        <SheetHeader className='border-border/70 border-b px-5 py-4 text-start'>
          <SheetTitle className='text-base font-bold break-all'>
            {model.model_name}
          </SheetTitle>
          <SheetDescription className='flex flex-wrap items-center gap-2 text-xs'>
            <Badge variant='outline'>{model.vendor}</Badge>
            <span>
              {channels.length > 0
                ? t('Last 24h site-wide · {{count}} channels', {
                    count: channels.length,
                  })
                : t('Channel details pending')}
            </span>
          </SheetDescription>
        </SheetHeader>

        <div className='flex flex-1 flex-col gap-4 overflow-y-auto px-5 pt-4 pb-6'>
          <section className='flex flex-col gap-2'>
            <h3 className='text-xs font-semibold'>
              {t('Model summary metrics (last 24h)')}
            </h3>
            <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
              <Kpi
                label={t('Success rate')}
                value={formatPlazaRate(summary.success_rate)}
                tone={plazaRateClassName(summary.success_rate)}
              />
              <Kpi
                label={t('Time to first token (TTFT)')}
                value={formatPlazaMs(summary.avg_ttft_ms)}
              />
              <Kpi
                label={t('Average latency')}
                value={formatPlazaMs(summary.avg_latency_ms)}
              />
              <Kpi
                label={t('Output speed (TPS)')}
                value={formatPlazaTps(summary.avg_tps)}
              />
            </div>
          </section>

          <section className='flex flex-col gap-2'>
            <h3 className='text-xs font-semibold'>
              {t('All channel performance metrics')}
            </h3>
            {channels.length > 0 ? (
              <div className='overflow-x-auto rounded-lg border'>
                <table className='w-full text-xs'>
                  <thead className='bg-muted/60 text-muted-foreground'>
                    <tr>
                      <th className='px-3 py-2 text-left font-medium'>
                        {t('Channel / Route')}
                      </th>
                      <th className='px-2 py-2 text-right font-medium'>
                        {t('Success rate')}
                      </th>
                      <th className='px-2 py-2 text-right font-medium'>
                        {t('Time to first token (TTFT)')}
                      </th>
                      <th className='px-2 py-2 text-right font-medium'>
                        {t('Average latency')}
                      </th>
                      <th className='px-2 py-2 text-right font-medium'>
                        {t('Output speed (TPS)')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {channelRows.map((row) => {
                      const channel = row.channel
                      const ttft = channel.avg_ttft_ms ?? channel.ttft_ms
                      return (
                        <tr key={row.key} className='border-t'>
                          <td className='px-3 py-2 font-medium'>
                            {channelLabel(channel, 0, (k, o) => t(k, o))}
                          </td>
                          <td
                            className={cn(
                              'px-2 py-2 text-right tabular-nums',
                              plazaRateClassName(channel.success_rate)
                            )}
                          >
                            {formatPlazaRate(channel.success_rate)}
                          </td>
                          <td className='px-2 py-2 text-right tabular-nums'>
                            {formatPlazaMs(ttft)}
                          </td>
                          <td className='px-2 py-2 text-right tabular-nums'>
                            {formatPlazaMs(channel.avg_latency_ms)}
                          </td>
                          <td className='px-2 py-2 text-right tabular-nums'>
                            {formatPlazaTps(channel.avg_tps, true)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className='bg-muted/60 text-muted-foreground rounded-lg px-3 py-5 text-center text-xs leading-relaxed'>
                {t(
                  "The current API (/api/perf-metrics/summary) does not yet return per-channel details or the TTFT field. The site-wide benchmark metrics for this model over the last 24 hours are shown above; once the backend provides channels[] and avg_ttft_ms, all channels' success rate, TTFT, average latency and output speed will be listed here automatically."
                )}
              </div>
            )}
          </section>

          <div className='bg-muted/60 text-muted-foreground rounded-lg px-3 py-2.5 text-xs leading-relaxed'>
            {t(
              "Channel details show all channels of this model's success rate, TTFT, average latency and TPS without group filtering."
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
