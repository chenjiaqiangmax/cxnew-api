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
import type { TFunction } from 'i18next'
import { Bell, Megaphone } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { LoadingState } from '@/components/loading-state'
import { RichContent } from '@/components/rich-content'
import { StatusBadge } from '@/components/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toIntlLocale } from '@/i18n/languages'
import {
  getAnnouncementKey,
  getAnnouncementTypeBadge,
} from '@/lib/announcement-key'
import { getAnnouncementColorClass } from '@/lib/colors'
import { formatTimestampRelative } from '@/lib/format'
import { formatDateTimeObject } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useNotificationStore } from '@/stores/notification-store'

interface AnnouncementItem {
  id?: number | string
  type?: string
  content?: string
  extra?: string
  publishDate?: string | Date
}

interface NotificationPopoverProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  unreadCount: number
  unreadNoticeCount?: number
  unreadAnnouncementsCount?: number
  unreadAnnouncementKeys?: string[]
  activeTab: 'notice' | 'announcements'
  onTabChange: (tab: 'notice' | 'announcements') => void
  notice: string
  announcements: AnnouncementItem[]
  loading: boolean
  noticeLoading?: boolean
  announcementsLoading?: boolean
  className?: string
}

function formatTimelineTimestamp(
  publishDate: string | Date | undefined,
  locale: Intl.LocalesArgument
): string {
  if (!publishDate) return ''

  const parsed =
    publishDate instanceof Date ? publishDate : new Date(publishDate)
  const timestamp = parsed.getTime()
  if (Number.isNaN(timestamp)) {
    return typeof publishDate === 'string' ? publishDate : ''
  }

  const absolute = formatDateTimeObject(parsed)
  if (timestamp > Date.now()) {
    return absolute
  }

  const relative = formatTimestampRelative(timestamp, 'milliseconds', locale)
  return `${relative} • ${absolute}`
}

function NoticeContent(props: {
  notice: string
  loading: boolean
  t: TFunction
}) {
  if (props.loading) {
    return <LoadingState className="min-h-48"/>
  }

  if (!props.notice) {
    return (
      <EmptyState
        icon={Bell}
        title={props.t('No announcements at this time')}
        className='min-h-48'
      />
    )
  }

  return (
    <ScrollArea className='h-[min(52vh,28rem)] pr-3'>
      <RichContent breaks content={props.notice} />
    </ScrollArea>
  )
}

function AnnouncementsContent(props: {
  announcements: AnnouncementItem[]
  unreadKeySet: ReadonlySet<string>
  loading: boolean
  locale: Intl.LocalesArgument
  t: TFunction
}) {
  if (props.loading) {
    return <LoadingState className="min-h-48"/>
  }

  if (props.announcements.length === 0) {
    return (
      <EmptyState
        icon={Megaphone}
        title={props.t('No system announcements')}
        className='min-h-48'
      />
    )
  }

  return (
    <ScrollArea className="h-[min(52vh,28rem)] pr-3">
      <div className='flex flex-col'>
        {props.announcements.map((item, idx) => {
          const announcementKey =
            getAnnouncementKey(item) || `announcement-${idx}`
          const isUnread = props.unreadKeySet.has(announcementKey)
          const typeBadge = getAnnouncementTypeBadge(item.type)
          const timeText = formatTimelineTimestamp(
            item.publishDate,
            props.locale
          )

          return (
            <div key={announcementKey}>
              <div
                data-slot='timeline-announcement-item'
                data-unread={isUnread ? 'true' : 'false'}
                className={cn(
                  'py-3 transition-colors',
                  isUnread && 'bg-primary/[0.04] my-1 rounded-lg px-2.5 py-2.5'
                )}
              >
                <div className='flex items-start gap-3'>
                  <span
                    className={cn(
                      'mt-1.5 inline-block size-2 shrink-0 rounded-full',
                      getAnnouncementColorClass(item.type),
                      !isUnread && 'opacity-60'
                    )}
                    aria-hidden='true'
                  />
                  <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
                    {typeBadge || isUnread ? (
                      <div className='flex flex-wrap items-center gap-1.5'>
                        {typeBadge ? (
                          <StatusBadge
                            label={props.t(typeBadge.labelKey)}
                            variant={typeBadge.variant}
                            size='sm'
                            copyable={false}
                            className='h-5 px-2 text-xs'
                          />
                        ) : null}
                        {isUnread ? (
                          <Badge
                            variant='secondary'
                            className='h-4 px-1.5 text-[10px] font-medium'
                          >
                            {props.t('Unread')}
                          </Badge>
                        ) : null}
                      </div>
                    ) : null}

                    <div
                      className={cn(
                        'text-sm',
                        isUnread ? 'text-foreground' : 'text-foreground/90'
                      )}
                    >
                      <RichContent breaks content={item.content || ''} />
                    </div>

                    {item.extra ? (
                      <div className='text-muted-foreground text-xs'>
                        <RichContent breaks content={item.extra} />
                      </div>
                    ) : null}

                    {timeText ? (
                      <div className='text-muted-foreground text-xs tabular-nums'>
                        {timeText}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
              {idx < props.announcements.length - 1 ? <Separator/> : null}
            </div>
          )
        })}
      </div>
    </ScrollArea>
  )
}

/**
 * Notification popover with Notice and Announcements tabs
 */
export function NotificationPopover(props: NotificationPopoverProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const readAnnouncementKeys = useNotificationStore(
    (state) => state.readAnnouncementKeys
  )

  const unreadKeySet = useMemo(() => {
    const readSet = new Set(readAnnouncementKeys)
    const result = new Set<string>(props.unreadAnnouncementKeys ?? [])
    for (const item of props.announcements) {
      const key = getAnnouncementKey(item)
      if (key && !readSet.has(key)) {
        result.add(key)
      }
    }
    return result
  }, [props.announcements, props.unreadAnnouncementKeys, readAnnouncementKeys])

  const noticeBadgeCount = props.unreadNoticeCount ?? 0
  const announcementsBadgeCount = props.unreadAnnouncementsCount ?? 0

  return (
    <Popover open={props.open} onOpenChange={props.onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type='button'
            variant='ghost'
            size='icon'
            className={cn('relative size-9', props.className)}
            aria-label={t('Notifications')}
          />
        }
      >
        <Bell className="size-[1.2rem]"/>
        {props.unreadCount > 0 ? (
          <Badge
            variant='destructive'
            className='absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center px-1 text-[10px] font-semibold tabular-nums'
          >
            {props.unreadCount > 99 ? '99+' : props.unreadCount}
          </Badge>
        ) : null}
      </PopoverTrigger>

      <PopoverContent
        align='end'
        sideOffset={8}
        className='w-[min(26rem,calc(100vw-1rem))] gap-3 p-3'
      >
        <PopoverHeader className="gap-1 px-1">
          <PopoverTitle>{t('System Announcements')}</PopoverTitle>
          <p className='text-muted-foreground text-xs'>
            {t('Latest platform updates and notices')}
          </p>
        </PopoverHeader>

        <Tabs
          value={props.activeTab}
          onValueChange={props.onTabChange as (value: string) => void}
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger className="gap-1.5" value="notice">
              <Bell className="size-3.5"/>
              <span>{t('Notice')}</span>
              {noticeBadgeCount > 0 ? (
                <span
                  className='bg-destructive inline-block size-1.5 shrink-0 rounded-full'
                  data-slot='notice-tab-unread-dot'
                  aria-hidden='true'
                />
              ) : null}
            </TabsTrigger>
            <TabsTrigger className="gap-1.5" value="announcements">
              <Megaphone className="size-3.5"/>
              <span>{t('Timeline')}</span>
              {announcementsBadgeCount > 0 ? (
                <Badge
                  variant='secondary'
                  className='h-4 min-w-4 px-1 text-[10px] font-medium tabular-nums'
                  data-slot='announcements-tab-unread-count'
                >
                  {announcementsBadgeCount > 99
                    ? '99+'
                    : announcementsBadgeCount}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>

          <TabsContent className="mt-2" value="notice">
            <NoticeContent
              notice={props.notice}
              loading={props.noticeLoading ?? props.loading}
              t={t}
            />
          </TabsContent>

          <TabsContent className="mt-2" value="announcements">
            <AnnouncementsContent
              announcements={props.announcements}
              unreadKeySet={unreadKeySet}
              loading={props.announcementsLoading ?? props.loading}
              locale={locale}
              t={t}
            />
          </TabsContent>
        </Tabs>

        <div className='flex justify-end'>
          <Button
            type='button'
            size='sm'
            onClick={() => props.onOpenChange(false)}
          >
            {t('Close')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
