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
import { CheckCheck, Megaphone } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode, useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { LoadingState } from '@/components/loading-state'
import { RichContent } from '@/components/rich-content'
import { StatusBadge } from '@/components/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IconBadge } from '@/components/ui/icon-badge'
import { useNotifications } from '@/hooks/use-notifications'
import { toIntlLocale } from '@/i18n/languages'
import {
  getAnnouncementKey,
  getAnnouncementTypeBadge,
  sortAnnouncementsByPublishDateDesc,
  readAutoOpenedAnnouncementKeys,
  rememberAutoOpenedAnnouncementKeys,
  clearAutoOpenedSignature,
  readDismissedTodayAnnouncementKeys,
  rememberDismissedTodayAnnouncementKeys,
} from '@/lib/announcement-key'
import { getAnnouncementColorClass } from '@/lib/colors'
import { formatTimestampRelative } from '@/lib/format'
import { formatDateTimeObject } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useNotificationStore } from '@/stores/notification-store'

/**
 * Login system announcements dialog.
 *
 * Layout contract (must stay in sync with the unit tests and delivery notes):
 * - Width: `sm:max-w-xl` (36rem / 576px); below `sm` the dialog is
 *   `calc(100vw - 1.5rem)` wide, leaving 12px gutters on both sides.
 * - Height / scrolling: outer `max-h-[min(82dvh,38rem,var(--dialog-available-height))]`
 *   with `overflow-hidden` and `contentHeight='auto'`; short single-item notices
 *   shrink-wrap naturally without dead whitespace, while long or multi-item lists
 *   scroll inside Dialog's `min-h-0 overflow-y-auto overscroll-contain` body
 *   wrapper (capped around ~460px on desktop) with header and footer pinned
 *   (`flex-shrink-0`).
 * - Radius / shadow: inherits `rounded-xl` from `ui/dialog.tsx` (1.4rem with the
 *   current `--radius: 1rem` theme token), plus `shadow-2xl shadow-black/10`
 *   (`dark:shadow-black/50`); the base `ring-1 ring-foreground/10` stays.
 * - Padding: header `px-5 py-4 pr-12 sm:px-6` (right padding clears the default
 *   close button), body `px-5 py-4 sm:px-6`, footer `px-4 py-3 sm:px-6 sm:py-4`.
 * - Type scale: title `text-base font-semibold leading-tight sm:text-lg` paired
 *   with a `tabular-nums` unread count badge; description `text-xs sm:text-sm`;
 *   announcement body `text-sm leading-relaxed`; extra notes `text-xs
 *   text-muted-foreground`; meta row pairs non-default semantic `StatusBadge`
 *   (`Ongoing` / `Success` / `Warning` / `Error`) with `text-xs
 *   text-muted-foreground tabular-nums` timestamps.
 * - Scope: renders all unread announcements in reverse chronological order
 *   (newest first) as a scrollable timeline inside the fixed header/footer.
 * - Read tracking: only announcements that actually enter the visible scroll
 *   viewport are marked read (when the body does not overflow, every rendered
 *   announcement counts as visible). Closing (Got it / X / Esc / backdrop)
 *   and "Don't show again today" flush the latest visible set only; off-screen
 *   announcements stay unread. "Don't show again today" suppresses the same
 *   batch for the rest of today while newly published or edited announcements
 *   can still prompt again.
 * - Actions: desktop row `sm:justify-between` (secondary outline "Don't show
 *   again today" left, primary "Got it" right); mobile keeps DialogFooter's
 *   `flex-col-reverse` with both buttons `w-full`, primary on top.
 * - Theme: semantic tokens only (`bg-popover`, `border-border`, `bg-muted/30`,
 *   `text-muted-foreground`); dark mode only adjusts shadow opacity.
 */
type AnnouncementRecord = Record<string, unknown>

function getText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
 * Meta time: relative ("2 hours ago") followed by the absolute local timestamp.
 * Entries slightly ahead of client clock within the skew allowance omit future
 * relative phrasing; invalid or missing dates render nothing.
 */
function formatAnnouncementTime(
  publishDate: unknown,
  locale: Intl.LocalesArgument
): { text: string; iso?: string } {
  const raw = getText(publishDate)
  if (!raw) return { text: '' }

  const date = new Date(raw)
  const timestamp = date.getTime()
  if (Number.isNaN(timestamp)) return { text: '' }

  const absolute = formatDateTimeObject(date)
  if (timestamp > Date.now()) {
    return { text: absolute, iso: date.toISOString() }
  }

  const relative = formatTimestampRelative(timestamp, 'milliseconds', locale)
  return {
    text: `${relative} • ${absolute}`,
    iso: date.toISOString(),
  }
}

type AnnouncementsDialogContentProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  loading: boolean
  /** All announcements in the current window (used to tell empty vs all-read apart). */
  announcements: AnnouncementRecord[]
  /** Unread announcements sorted newest first for rendering. */
  unreadAnnouncements: AnnouncementRecord[]
  /** Remaining unread among the displayed batch; defaults to unreadAnnouncements.length. */
  remainingUnreadCount?: number
  /** Reports keys of announcements that entered the visible scroll viewport. */
  onAnnouncementsSeen?: (keys: string[]) => void
  onDismissToday: () => void
}

/**
 * Pure presentation of the announcements dialog: loading, empty announcements,
 * no-unread and populated timeline states. Exported so state coverage can render it
 * directly without driving the auto-open effect.
 */
export function AnnouncementsDialogContent(
  props: AnnouncementsDialogContentProps
) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const hasAnnouncements = props.announcements.length > 0
  const hasDisplayedUnread = props.unreadAnnouncements.length > 0
  const remainingUnreadCount =
    props.remainingUnreadCount ?? props.unreadAnnouncements.length
  const hasRemainingUnread = remainingUnreadCount > 0
  const listRef = useRef<HTMLDivElement | null>(null)
  const [listElement, setListElement] = useState<HTMLDivElement | null>(null)
  const reportedSeenRef = useRef<Set<string>>(new Set())
  const open = props.open
  const loading = props.loading
  const onAnnouncementsSeen = props.onAnnouncementsSeen
  const handleListRef = useCallback((node: HTMLDivElement | null) => {
    listRef.current = node
    setListElement(node)
  }, [])

  const reportVisibleAnnouncements = useCallback(() => {
    if (!open || loading || !onAnnouncementsSeen) return
    const listEl = listRef.current
    if (!listEl) return

    const items = [
      ...listEl.querySelectorAll<HTMLElement>('[data-slot="announcement-item"]'),
    ]
    if (items.length === 0) return

    const scrollEl = listEl.closest<HTMLElement>('.overflow-y-auto')
    const isOverflowing =
      scrollEl !== null && scrollEl.scrollHeight > scrollEl.clientHeight + 1

    const visibleKeys: string[] = []
    if (!scrollEl || !isOverflowing) {
      for (const item of items) {
        const key = item.getAttribute('data-announcement-key')
        if (key) visibleKeys.push(key)
      }
    } else {
      const containerRect = scrollEl.getBoundingClientRect()
      if (containerRect.height > 0) {
        for (const item of items) {
          const rect = item.getBoundingClientRect()
          const overlap =
            Math.min(rect.bottom, containerRect.bottom) -
            Math.max(rect.top, containerRect.top)
          if (overlap > 0) {
            const key = item.getAttribute('data-announcement-key')
            if (key) visibleKeys.push(key)
          }
        }
      }
    }

    const freshKeys = visibleKeys.filter(
      (key) => !reportedSeenRef.current.has(key)
    )
    if (freshKeys.length === 0) return
    for (const key of freshKeys) {
      reportedSeenRef.current.add(key)
    }
    onAnnouncementsSeen(freshKeys)
  }, [loading, onAnnouncementsSeen, open])

  useEffect(() => {
    if (!open || loading || !onAnnouncementsSeen || !listElement) return
    reportedSeenRef.current = new Set()
    reportVisibleAnnouncements()

    const scrollEl = listElement.closest<HTMLElement>('.overflow-y-auto')
    if (!scrollEl) return

    let rafId = 0
    const scheduleCheck = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(() => {
        rafId = 0
        reportVisibleAnnouncements()
      })
    }

    scrollEl.addEventListener('scroll', scheduleCheck, { passive: true })
    window.addEventListener('resize', scheduleCheck)
    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(scheduleCheck)
      observer.observe(scrollEl)
      observer.observe(listElement)
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      scrollEl.removeEventListener('scroll', scheduleCheck)
      window.removeEventListener('resize', scheduleCheck)
      observer?.disconnect()
    }
  }, [
    open,
    loading,
    listElement,
    props.unreadAnnouncements,
    onAnnouncementsSeen,
    reportVisibleAnnouncements,
  ])

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      reportVisibleAnnouncements()
    }
    props.onOpenChange(nextOpen)
  }

  const handleDismissTodayClick = () => {
    reportVisibleAnnouncements()
    props.onDismissToday()
  }

  let content: ReactNode
  if (props.loading) {
    content = <LoadingState className='min-h-[180px]' />
  } else if (!hasAnnouncements) {
    content = (
      <div className='flex flex-1 items-center justify-center'>
        <EmptyState
          icon={Megaphone}
          title={t('No system announcements')}
          className='min-h-[180px]'
        />
      </div>
    )
  } else if (!hasDisplayedUnread) {
    content = (
      <div className='flex flex-1 items-center justify-center'>
        <EmptyState
          icon={CheckCheck}
          title={t('No unread announcements')}
          className='min-h-[180px]'
        />
      </div>
    )
  } else {
    content = (
      <div ref={handleListRef} className='divide-y divide-border/60'>
        {props.unreadAnnouncements.map((item, index) => {
          const key = getAnnouncementKey(item) || `announcement-${index}`
          const contentText = getText(item.content)
          const extraText = getText(item.extra)
          const type = getText(item.type) || undefined
          const typeBadge = getAnnouncementTypeBadge(type)
          const timeMeta = formatAnnouncementTime(item.publishDate, locale)
          const hasMetaRow = Boolean(typeBadge || timeMeta.text)

          return (
            <article
              key={key}
              data-slot='announcement-item'
              data-announcement-key={key}
              className='py-3.5 first:pt-0 last:pb-0'
            >
              <div className='flex items-start gap-3'>
                <span
                  className={cn(
                    'mt-1.5 inline-block size-2 shrink-0 rounded-full',
                    getAnnouncementColorClass(type)
                  )}
                  aria-hidden='true'
                />
                <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
                  {hasMetaRow ? (
                    <div className='flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground'>
                      {typeBadge ? (
                        <StatusBadge
                          label={t(typeBadge.labelKey)}
                          variant={typeBadge.variant}
                          size='sm'
                          copyable={false}
                          className='h-5 px-2 text-xs'
                        />
                      ) : null}
                      {timeMeta.text ? (
                        <time
                          dateTime={timeMeta.iso}
                          className='tabular-nums'
                        >
                          {timeMeta.text}
                        </time>
                      ) : null}
                    </div>
                  ) : null}
                  <RichContent
                    breaks
                    content={contentText}
                    className='text-sm leading-relaxed text-foreground'
                  />
                  {extraText ? (
                    <RichContent
                      breaks
                      content={extraText}
                      className='text-xs text-muted-foreground'
                    />
                  ) : null}
                </div>
              </div>
            </article>
          )
        })}
      </div>
    )
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={handleDialogOpenChange}
      title={
        <span className='flex items-center gap-2.5'>
          <IconBadge size="sm" tone="warning">
            <Megaphone/>
          </IconBadge>
          <span>{t('System Announcements')}</span>
          {!props.loading && hasRemainingUnread ? (
            <Badge
              variant='secondary'
              className='h-5 min-w-5 px-1.5 text-xs font-medium tabular-nums'
              data-slot='announcement-unread-count'
            >
              {remainingUnreadCount}
            </Badge>
          ) : null}
        </span>
      }
      description={t('Latest platform updates and notices')}
      contentClassName='flex max-h-[min(82dvh,38rem,var(--dialog-available-height))] flex-col gap-0 overflow-hidden p-0 shadow-2xl shadow-black/10 max-sm:w-[calc(100vw-1.5rem)] max-sm:max-w-[calc(100vw-1.5rem)] sm:max-w-xl sm:p-0 dark:shadow-black/50'
      headerClassName='flex-shrink-0 gap-1 border-b border-border/60 px-5 py-4 pr-12 sm:px-6'
      titleClassName='text-base font-semibold leading-tight sm:text-lg'
      descriptionClassName='text-xs text-muted-foreground sm:text-sm'
      bodyClassName='flex flex-col px-5 py-4 sm:px-6'
      footerClassName='mx-0 mb-0 flex-shrink-0 gap-2 border-t border-border/60 bg-muted/30 px-4 py-3 sm:mx-0 sm:mb-0 sm:justify-between sm:px-6 sm:py-4'
      contentHeight='auto'
      footer={
        <>
          <Button
            type='button'
            variant='outline'
            className='w-full sm:w-auto'
            onClick={handleDismissTodayClick}
          >
            {t("Don't show again today")}
          </Button>
          <Button
            type='button'
            className='w-full sm:w-auto'
            onClick={() => handleDialogOpenChange(false)}
          >
            {t('Got it')}
          </Button>
        </>
      }
    >
      {content}
    </Dialog>
  )
}

/**
 * Connected announcements dialog mounted once in AuthenticatedLayout.
 *
 * Auto-open contract: opens when (a) fresh non-placeholder status data has
 * arrived, (b) there is at least one published unread announcement in the
 * 20-item window, (c) the current unread set is not already auto-opened in this
 * browser session, (d) not closed in this mounted session as the same batch,
 * and (e) not suppressed by "Don't show again today" for the same batch.
 *
 * Read tracking: announcements are marked read only when reported visible by
 * AnnouncementsDialogContent (all rendered items when the body does not
 * overflow; those intersecting the scroll viewport when it does). Closing
 * flushes the latest visible set only, leaving off-screen announcements unread.
 * The unread remainder is suppressed for the current mounted session after
 * closing, so it will prompt again on the next entry (new mount/session) or
 * when a new/edited announcement appears.
 */
export function AnnouncementsDialog() {
  const { announcements, announcementsLoading } = useNotifications()
  const readAnnouncementKeys = useNotificationStore(
    (state) => state.readAnnouncementKeys
  )
  const markAnnouncementsRead = useNotificationStore(
    (state) => state.markAnnouncementsRead
  )
  const closedUntilDate = useNotificationStore(
    (state) => state.closedUntilDate
  )
  const setClosedUntilDate = useNotificationStore(
    (state) => state.setClosedUntilDate
  )
  const [open, setOpen] = useState(false)
  const [displayedUnread, setDisplayedUnread] = useState<AnnouncementRecord[]>(
    []
  )
  const closedInMountKeysRef = useRef<Set<string>>(new Set())

  const readKeySet = useMemo(
    () => new Set(readAnnouncementKeys),
    [readAnnouncementKeys]
  )

  const unreadAnnouncements = useMemo(
    () =>
      sortAnnouncementsByPublishDateDesc(
        announcements.filter(
          (item) => !readKeySet.has(getAnnouncementKey(item))
        )
      ),
    [announcements, readKeySet]
  )

  useEffect(() => {
    if (announcementsLoading || open) return
    if (unreadAnnouncements.length === 0) return

    const unreadKeys = unreadAnnouncements
      .map((item) => getAnnouncementKey(item))
      .filter(Boolean)
    if (unreadKeys.length === 0) return

    const autoOpenedKeys = new Set(readAutoOpenedAnnouncementKeys())
    if (
      autoOpenedKeys.size > 0 &&
      unreadKeys.every((key) => autoOpenedKeys.has(key))
    ) {
      return
    }

    if (
      closedInMountKeysRef.current.size > 0 &&
      unreadKeys.every((key) => closedInMountKeysRef.current.has(key))
    ) {
      return
    }

    const today = new Date().toDateString()
    if (closedUntilDate === today) {
      const dismissedKeys = new Set(readDismissedTodayAnnouncementKeys(today))
      if (dismissedKeys.size === 0) return
      if (unreadKeys.every((key) => dismissedKeys.has(key))) return
    }

    rememberAutoOpenedAnnouncementKeys(unreadKeys)
    // The dialog can only open once fresh status data arrives; snapshotting
    // the batch preserves the visible items during the close fade-out.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDisplayedUnread(unreadAnnouncements)
    setOpen(true)
  }, [announcementsLoading, open, unreadAnnouncements, closedUntilDate])

  const visibleUnread =
    displayedUnread.length > 0 ? displayedUnread : unreadAnnouncements

  const remainingUnreadCount = useMemo(
    () =>
      visibleUnread.filter(
        (item) => !readKeySet.has(getAnnouncementKey(item))
      ).length,
    [visibleUnread, readKeySet]
  )

  const handleAnnouncementsSeen = useCallback(
    (keys: string[]) => {
      if (keys.length === 0) return
      markAnnouncementsRead(keys)
    },
    [markAnnouncementsRead]
  )

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDisplayedUnread(unreadAnnouncements)
      setOpen(true)
      return
    }
    for (const item of visibleUnread) {
      const key = getAnnouncementKey(item)
      if (key) closedInMountKeysRef.current.add(key)
    }
    clearAutoOpenedSignature()
    setOpen(false)
  }

  const handleDismissToday = () => {
    const today = new Date().toDateString()
    const displayedKeys = visibleUnread
      .map((item) => getAnnouncementKey(item))
      .filter(Boolean)
    rememberDismissedTodayAnnouncementKeys(today, displayedKeys)
    setClosedUntilDate(today)
    for (const key of displayedKeys) {
      closedInMountKeysRef.current.add(key)
    }
    clearAutoOpenedSignature()
    setOpen(false)
  }

  return (
    <AnnouncementsDialogContent
      open={open}
      onOpenChange={handleOpenChange}
      loading={announcementsLoading}
      announcements={announcements}
      unreadAnnouncements={visibleUnread}
      remainingUnreadCount={remainingUnreadCount}
      onAnnouncementsSeen={handleAnnouncementsSeen}
      onDismissToday={handleDismissToday}
    />
  )
}
