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
import { useMemo, useState } from 'react'

import { useStatus } from '@/hooks/use-status'
import {
  getAnnouncementKey,
  isAnnouncementPublished,
} from '@/lib/announcement-key'
import { getNotice } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useNotificationStore } from '@/stores/notification-store'

type NotificationTab = 'notice' | 'announcements'

function resolvePreferredTab(params: {
  currentTab: NotificationTab
  noticeUnread: number
  announcementsUnread: number
  hasNotice: boolean
  hasAnnouncements: boolean
}): NotificationTab {
  if (params.currentTab === 'announcements' && params.announcementsUnread > 0) {
    return 'announcements'
  }
  if (params.currentTab === 'notice' && params.noticeUnread > 0) {
    return 'notice'
  }
  if (params.announcementsUnread > 0) {
    return 'announcements'
  }
  if (params.noticeUnread > 0) {
    return 'notice'
  }
  if (
    params.currentTab === 'notice' &&
    !params.hasNotice &&
    params.hasAnnouncements
  ) {
    return 'announcements'
  }
  if (
    params.currentTab === 'announcements' &&
    !params.hasAnnouncements &&
    params.hasNotice
  ) {
    return 'notice'
  }
  return params.currentTab
}

/**
 * Hook to manage notifications (Notice + Announcements).
 * Provides unread counts, independent loading readiness, and read status management.
 */
export function useNotifications() {
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<NotificationTab>('notice')
  const [highlightedAnnouncementKeys, setHighlightedAnnouncementKeys] =
    useState<string[]>([])

  // Fetch Notice from API
  const {
    data: noticeResponse,
    isLoading: noticeLoading,
    refetch: refetchNotice,
  } = useQuery({
    queryKey: ['notice'],
    queryFn: async () => requireServerSuccess(await getNotice()),
    staleTime: 1000 * 60 * 5, // 5 minutes
  })

  // Fetch Announcements from status; wait for fresh (non-placeholder) status before auto-prompting.
  const {
    status,
    loading: statusLoading,
    isPlaceholderData: statusIsPlaceholder,
  } = useStatus()
  const announcementsLoading = statusLoading || statusIsPlaceholder
  const announcementsEnabled = status?.announcements_enabled ?? false
  const announcements = useMemo<Record<string, unknown>[]>(() => {
    if (!announcementsEnabled) return []
    const rawList = (status?.announcements || []) as Record<string, unknown>[]
    return rawList.filter((item) => isAnnouncementPublished(item)).slice(0, 20)
  }, [announcementsEnabled, status?.announcements])

  const lastReadNotice = useNotificationStore((state) => state.lastReadNotice)
  const readAnnouncementKeys = useNotificationStore(
    (state) => state.readAnnouncementKeys
  )
  const markNoticeRead = useNotificationStore((state) => state.markNoticeRead)
  const markAnnouncementsRead = useNotificationStore(
    (state) => state.markAnnouncementsRead
  )

  const readAnnouncementKeySet = useMemo(
    () => new Set(readAnnouncementKeys),
    [readAnnouncementKeys]
  )

  // Extract notice content
  const noticeContent = noticeResponse?.success
    ? (noticeResponse.data || '').trim()
    : ''

  const unreadAnnouncementKeyList = useMemo(() => {
    const keys: string[] = []
    for (const item of announcements) {
      const key = getAnnouncementKey(item)
      if (key && !readAnnouncementKeySet.has(key)) {
        keys.push(key)
      }
    }
    return keys
  }, [announcements, readAnnouncementKeySet])

  // Calculate unread counts
  const unreadCounts = useMemo(() => {
    const noticeUnread =
      noticeContent && noticeContent !== lastReadNotice ? 1 : 0
    const announcementsUnread = unreadAnnouncementKeyList.length

    return {
      notice: noticeUnread,
      announcements: announcementsUnread,
      total: noticeUnread + announcementsUnread,
    }
  }, [noticeContent, lastReadNotice, unreadAnnouncementKeyList])

  const captureAndMarkAnnouncementsRead = () => {
    if (unreadAnnouncementKeyList.length > 0) {
      setHighlightedAnnouncementKeys((prev) => [
        ...new Set([...prev, ...unreadAnnouncementKeyList]),
      ])
    }
    if (announcements.length > 0) {
      markAnnouncementsRead(
        announcements.map((item) => getAnnouncementKey(item))
      )
    }
  }

  const handleOpenPopover = (tab?: NotificationTab) => {
    const nextTab =
      tab ??
      resolvePreferredTab({
        currentTab: activeTab,
        noticeUnread: unreadCounts.notice,
        announcementsUnread: unreadCounts.announcements,
        hasNotice: Boolean(noticeContent),
        hasAnnouncements: announcements.length > 0,
      })

    if (nextTab === 'notice' && noticeContent) {
      markNoticeRead(noticeContent)
    }
    if (nextTab === 'announcements') {
      captureAndMarkAnnouncementsRead()
    }

    setActiveTab(nextTab)
    setPopoverOpen(true)
  }

  const handlePopoverOpenChange = (open: boolean) => {
    if (open) {
      handleOpenPopover()
      return
    }

    setPopoverOpen(false)
    setHighlightedAnnouncementKeys([])
  }

  const handleTabChange = (tab: NotificationTab) => {
    setActiveTab(tab)

    if (tab === 'notice' && noticeContent) {
      markNoticeRead(noticeContent)
    }
    if (tab === 'announcements') {
      captureAndMarkAnnouncementsRead()
    }
  }

  return {
    // Data
    notice: noticeContent,
    announcements,
    loading: noticeLoading || statusLoading,
    noticeLoading,
    announcementsLoading,

    // Unread counts & session highlight snapshot
    unreadCount: unreadCounts.total,
    unreadNoticeCount: unreadCounts.notice,
    unreadAnnouncementsCount: unreadCounts.announcements,
    unreadAnnouncementKeys: highlightedAnnouncementKeys,

    // Popover state
    popoverOpen,
    setPopoverOpen: handlePopoverOpenChange,
    activeTab,
    setActiveTab: handleTabChange,

    // Actions
    openPopover: handleOpenPopover,
    closePopover: () => {
      setPopoverOpen(false)
      setHighlightedAnnouncementKeys([])
    },
    refetchNotice,
  }
}
