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
import { Megaphone } from 'lucide-react'
import { memo, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { Badge } from '@/components/ui/badge'
import { IconBadge } from '@/components/ui/icon-badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useAnnouncements } from '@/features/dashboard/hooks/use-status-data'
import { getPreviewText } from '@/features/dashboard/lib'
import type { AnnouncementItem } from '@/features/dashboard/types'
import {
  getAnnouncementKey,
  getAnnouncementTypeBadge,
} from '@/lib/announcement-key'
import { getAnnouncementColorClass } from '@/lib/colors'
import { formatDateTimeObject } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useNotificationStore } from '@/stores/notification-store'

import { PanelWrapper } from '../ui/panel-wrapper'
import { AnnouncementDetailModal } from './announcement-detail-dialog'

const AnnouncementStatusDot = memo(function AnnouncementStatusDot(props: {
  type?: string
  unread: boolean
}) {
  return (
    <span
      className={cn(
        'mt-1.5 inline-block size-2 shrink-0 rounded-full transition-opacity',
        getAnnouncementColorClass(props.type),
        !props.unread && 'opacity-55'
      )}
      aria-hidden='true'
    />
  )
})

export function AnnouncementsPanel() {
  const { t } = useTranslation()
  const { items: list, loading } = useAnnouncements()
  const readAnnouncementKeys = useNotificationStore(
    (state) => state.readAnnouncementKeys
  )
  const markAnnouncementsRead = useNotificationStore(
    (state) => state.markAnnouncementsRead
  )
  const [selectedAnnouncement, setSelectedAnnouncement] =
    useState<AnnouncementItem | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)

  const readKeySet = useMemo(
    () => new Set(readAnnouncementKeys),
    [readAnnouncementKeys]
  )

  const unreadCount = useMemo(
    () =>
      list.filter((item) => !readKeySet.has(getAnnouncementKey(item))).length,
    [list, readKeySet]
  )

  const handleAnnouncementClick = (item: AnnouncementItem) => {
    markAnnouncementsRead([getAnnouncementKey(item)])
    setSelectedAnnouncement(item)
    setIsDialogOpen(true)
  }

  return (
    <PanelWrapper
      title={
        <span className='flex items-center gap-2'>
          <IconBadge size="sm" tone="warning">
            <Megaphone/>
          </IconBadge>
          <span>{t('Announcements')}</span>
          {unreadCount > 0 ? (
            <Badge
              variant='secondary'
              className='h-5 min-w-5 px-1.5 text-xs font-medium tabular-nums'
              data-slot='panel-unread-count'
            >
              {unreadCount}
            </Badge>
          ) : null}
        </span>
      }
      description={t('Latest platform updates and notices')}
      loading={loading}
      empty={!list.length}
      emptyMessage={t('No announcements at this time')}
      height='h-72'
      contentClassName='p-0'
    >
      <ScrollArea className="h-72">
        <div>
          {list.map((item: AnnouncementItem, idx: number) => {
            const announcementKey =
              getAnnouncementKey(item) || `announcement-${idx}`
            const isUnread = !readKeySet.has(announcementKey)
            const typeBadge = getAnnouncementTypeBadge(item.type)

            return (
              <button
                key={announcementKey}
                type='button'
                data-unread={isUnread ? 'true' : 'false'}
                onClick={() => handleAnnouncementClick(item)}
                className={cn(
                  'group hover:bg-muted/40 w-full px-3 py-3 text-left transition-colors sm:px-5 sm:py-3.5',
                  isUnread && 'bg-primary/[0.025]',
                  idx < list.length - 1 && 'border-border/60 border-b'
                )}
              >
                <div className='flex items-start gap-2.5'>
                  <AnnouncementStatusDot type={item.type} unread={isUnread} />
                  <div className='flex min-w-0 flex-1 flex-col gap-1'>
                    <div className='flex min-w-0 items-center gap-2'>
                      <p
                        className={cn(
                          'min-w-0 flex-1 line-clamp-1 text-sm',
                          isUnread
                            ? 'text-foreground font-semibold'
                            : 'text-muted-foreground font-normal'
                        )}
                      >
                        {getPreviewText(item.content)}
                      </p>
                      {isUnread ? (
                        <Badge
                          variant='secondary'
                          className='h-4 shrink-0 px-1.5 text-[10px] font-medium'
                        >
                          {t('Unread')}
                        </Badge>
                      ) : null}
                    </div>
                    <div className='flex items-center justify-between gap-2'>
                      <div className='flex min-w-0 items-center gap-2'>
                        {typeBadge ? (
                          <StatusBadge
                            label={t(typeBadge.labelKey)}
                            variant={typeBadge.variant}
                            size='sm'
                            copyable={false}
                            className='h-4 px-1.5 text-[11px]'
                          />
                        ) : null}
                        {item.publishDate ? (
                          <time className='text-muted-foreground/60 truncate text-xs tabular-nums'>
                            {formatDateTimeObject(new Date(item.publishDate))}
                          </time>
                        ) : null}
                      </div>
                      <span className='text-muted-foreground/40 shrink-0 text-xs opacity-0 transition-opacity group-hover:opacity-100'>
                        {t('Click for details')}
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      </ScrollArea>

      <AnnouncementDetailModal
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        announcement={selectedAnnouncement}
      />
    </PanelWrapper>
  )
}
