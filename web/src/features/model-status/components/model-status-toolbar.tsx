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
import { RefreshCw, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

import {
  ALL_GROUPS_VALUE,
  AUTO_REFRESH_OPTIONS,
  autoRefreshLabelKey,
  WINDOW_OPTIONS,
  windowLabelKey,
} from '../constants'

type ToolbarProps = {
  search: string
  onSearchChange: (value: string) => void
  groupValue: string
  groupOptions: { value: string; label: string }[]
  onGroupChange: (value: string) => void
  windowHours: number
  onWindowChange: (hours: number) => void
  autoRefreshMs: number
  onAutoRefreshChange: (ms: number) => void
}

type RefreshProps = {
  refreshing: boolean
  onRefresh: () => void
  /** 上次成功拉取的时间戳（毫秒），0 表示还没成功过。 */
  updatedAt: number
  updatedAtText: string
}

/** 筛选区随内容滚动，窄屏时只固定标题和刷新操作。 */
export function ModelStatusToolbar(props: ToolbarProps) {
  const { t } = useTranslation()

  return (
    <div className='grid min-w-0 grid-cols-2 items-center gap-2 @min-[660px]/status:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9rem_11rem]'>
      <div className='relative min-w-0'>
        <Search
          className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2'
          aria-hidden='true'
        />
        <Input
          value={props.search}
          onChange={(event) => props.onSearchChange(event.target.value)}
          placeholder={t('Model Status: search placeholder')}
          aria-label={t('Model Status: search placeholder')}
          className='h-9 w-full min-w-0 pl-8 text-sm sm:h-8 sm:text-xs'
        />
      </div>

      <Select
        value={props.groupValue}
        onValueChange={(value) => props.onGroupChange(value as string)}
      >
        <SelectTrigger
          className='w-full min-w-0 text-xs max-sm:data-[size=default]:h-9'
          aria-label={t('Model Status: filter by group')}
        >
          {/* Base UI 的 SelectValue 不自动取选项文本，必须显式给出，否则显示原始 value。 */}
          <SelectValue className='min-w-0 truncate'>
            {props.groupValue === ALL_GROUPS_VALUE
              ? t('Model Status: all groups')
              : (props.groupOptions.find(
                  (option) => option.value === props.groupValue
                )?.label ?? props.groupValue)}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value={ALL_GROUPS_VALUE}>
              {t('Model Status: all groups')}
            </SelectItem>
            {props.groupOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>

      <Select
        value={String(props.windowHours)}
        onValueChange={(value) => props.onWindowChange(Number(value))}
      >
        <SelectTrigger
          className='w-full min-w-0 text-xs max-sm:data-[size=default]:h-9'
          aria-label={t('Model Status: time window')}
        >
          <SelectValue className='min-w-0 truncate'>
            {t(windowLabelKey(props.windowHours))}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {WINDOW_OPTIONS.map((option) => (
              <SelectItem key={option.hours} value={String(option.hours)}>
                {t(option.labelKey)}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>

      <Select
        value={String(props.autoRefreshMs)}
        onValueChange={(value) => props.onAutoRefreshChange(Number(value))}
      >
        <SelectTrigger
          className='w-full min-w-0 text-xs max-sm:data-[size=default]:h-9'
          aria-label={t('Model Status: auto refresh')}
        >
          <SelectValue className='min-w-0 truncate'>
            {t('Model Status: auto refresh label', {
              label: t(autoRefreshLabelKey(props.autoRefreshMs)),
            })}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {AUTO_REFRESH_OPTIONS.map((option) => (
              <SelectItem key={option.ms} value={String(option.ms)}>
                {t('Model Status: auto refresh label', {
                  label: t(option.labelKey),
                })}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  )
}

/** 保持刷新按钮占位，避免请求期间标题或更新时间跳动。 */
export function RefreshControls(props: RefreshProps) {
  const { t } = useTranslation()
  return (
    <div className='flex flex-wrap items-center justify-end gap-2'>
      <span className='text-muted-foreground text-xs tabular-nums max-[360px]:max-w-16'>
        {props.updatedAt > 0
          ? t('Model Status: updated at', { time: props.updatedAtText })
          : t('Model Status: not loaded')}
      </span>

      <Button
        type='button'
        variant='outline'
        size='sm'
        className='h-8 min-w-24 gap-1.5 text-xs'
        // 请求进行中时禁用，避免重复刷新；同时给用户明确的「正在刷新」反馈，
        // 不然按下去看起来毫无反应。
        disabled={props.refreshing}
        aria-busy={props.refreshing}
        onClick={props.onRefresh}
      >
        <RefreshCw
          data-icon='inline-start'
          className={cn(props.refreshing && 'motion-safe:animate-spin')}
          aria-hidden='true'
        />
        {props.refreshing
          ? t('Model Status: refreshing')
          : t('Model Status: refresh')}
      </Button>
    </div>
  )
}
