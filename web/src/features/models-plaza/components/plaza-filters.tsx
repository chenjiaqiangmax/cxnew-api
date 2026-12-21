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
import { ChevronDown, ChevronUp } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { formatPlazaRatio } from '../lib/format'

type VendorFilterProps = {
  vendors: Array<[string, { length: number }]>
  value: string
  onChange: (vendor: string) => void
}

/**
 * Vendor tabs clamped to two rows with a "more" toggle, matching the
 * standalone page's behaviour when many vendors are visible.
 */
function VendorFilter(props: VendorFilterProps) {
  const { t } = useTranslation()
  const listRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [maxHeight, setMaxHeight] = useState<number | null>(null)
  const [hiddenCount, setHiddenCount] = useState(0)
  const [overflowing, setOverflowing] = useState(false)

  const measure = useCallback(() => {
    const el = listRef.current
    if (!el) return
    const buttons = [...el.children] as HTMLElement[]
    if (!buttons.length) {
      setOverflowing(false)
      setMaxHeight(null)
      setHiddenCount(0)
      return
    }
    const rowHeight = buttons[0].offsetHeight || 0
    if (!rowHeight) {
      setOverflowing(false)
      setMaxHeight(null)
      setHiddenCount(0)
      return
    }
    const tops = [...new Set(buttons.map((button) => button.offsetTop))].sort(
      (a, b) => a - b
    )
    if (tops.length <= 2) {
      setOverflowing(false)
      setMaxHeight(null)
      setHiddenCount(0)
      return
    }
    setOverflowing(true)
    if (expanded) {
      setMaxHeight(null)
      setHiddenCount(0)
      return
    }
    setMaxHeight(tops[1] - tops[0] + rowHeight + 2)
    setHiddenCount(
      buttons.filter((button) => button.offsetTop > tops[1]).length
    )
  }, [expanded])

  useLayoutEffect(() => {
    // Two-row clamping requires measuring rendered button offsets after layout.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    measure()
  }, [measure, props.vendors])

  useEffect(() => {
    const onResize = () => measure()
    window.addEventListener('resize', onResize)
    const target = listRef.current?.parentElement
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && target) {
      observer = new ResizeObserver(onResize)
      observer.observe(target)
    }
    return () => {
      window.removeEventListener('resize', onResize)
      observer?.disconnect()
    }
  }, [measure])

  return (
    <div className='flex min-w-0 flex-1 flex-wrap items-start gap-1.5'>
      <div
        ref={listRef}
        className={cn(
          'flex min-w-0 flex-wrap gap-1.5',
          !expanded && maxHeight ? 'overflow-hidden' : ''
        )}
        style={!expanded && maxHeight ? { maxHeight } : undefined}
      >
        {props.vendors.map(([vendor, models]) => {
          const active = vendor === props.value
          return (
            <Button
              key={vendor}
              type='button'
              variant='outline'
              size='xs'
              aria-pressed={active}
              className={cn(
                'h-auto flex-col items-start gap-0.5 rounded-lg px-3 py-1.5 text-left',
                active && 'border-primary bg-primary/10 text-primary'
              )}
              onClick={() => props.onChange(vendor)}
            >
              <span className='text-xs font-medium'>{vendor}</span>
              <span className='text-muted-foreground text-[10px] font-normal'>
                {t('{{count}} models', { count: models.length })}
              </span>
            </Button>
          )
        })}
      </div>
      {overflowing && (
        <Button
          type='button'
          variant='ghost'
          size='xs'
          className='text-muted-foreground h-7 shrink-0 px-2 text-xs'
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded
            ? t('Collapse')
            : t('{{count}} more', { count: hiddenCount })}
          {expanded ? (
            <ChevronUp className='size-3.5' aria-hidden='true' />
          ) : (
            <ChevronDown className='size-3.5' aria-hidden='true' />
          )}
        </Button>
      )}
    </div>
  )
}

type PlazaFiltersProps = {
  vendors: Array<[string, { length: number }]>
  vendor: string
  onVendorChange: (vendor: string) => void
  groups: string[]
  group: string
  onGroupChange: (group: string) => void
  groupRatio: Record<string, number>
  groupLabel: (group: string) => string
  groupCount: (group: string) => number
  hint: string
}

/** The vendor and group filter panel shown above the card grid. */
export function PlazaFilters(props: PlazaFiltersProps) {
  const { t } = useTranslation()

  return (
    <section className='bg-card mb-4 flex flex-col gap-3 rounded-xl border p-3.5 shadow-sm'>
      <div className='flex flex-wrap items-start gap-2'>
        <span className='text-muted-foreground w-10 shrink-0 pt-2 text-xs'>
          {t('Vendor')}
        </span>
        <VendorFilter
          vendors={props.vendors}
          value={props.vendor}
          onChange={props.onVendorChange}
        />
      </div>
      <div className='border-border/60 flex flex-wrap items-start gap-2 border-t pt-3'>
        <span className='text-muted-foreground w-10 shrink-0 pt-1.5 text-xs'>
          {t('Group')}
        </span>
        <div className='flex min-w-0 flex-1 flex-wrap items-center gap-1.5'>
          {props.groups.map((group) => {
            const active = group === props.group
            const ratio = props.groupRatio[group] ?? 1
            const count = props.groupCount(group)
            const name = props.groupLabel(group)
            return (
              <Button
                key={group}
                type='button'
                variant='outline'
                size='xs'
                aria-pressed={active}
                title={`${name}｜${t('{{count}} models', { count })}｜${formatPlazaRatio(ratio)}`}
                className={cn(
                  'h-7 rounded-full px-2.5 text-xs',
                  active && 'border-primary bg-primary/10 text-primary'
                )}
                onClick={() => props.onGroupChange(group)}
              >
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    active ? 'bg-primary' : 'bg-muted-foreground/40'
                  )}
                />
                <span>{name}</span>
                <span
                  className={cn(
                    'text-[10px] font-normal tabular-nums',
                    ratio !== 1 ? 'text-warning' : 'text-muted-foreground'
                  )}
                >
                  {count} · {formatPlazaRatio(ratio)}
                </span>
              </Button>
            )
          })}
        </div>
        {props.hint && (
          <span className='text-muted-foreground shrink-0 pt-1.5 text-xs'>
            {props.hint}
          </span>
        )}
      </div>
    </section>
  )
}
