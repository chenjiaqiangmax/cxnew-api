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
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { LoadingState } from '@/components/loading-state'
import { RichContent } from '@/components/rich-content'
import { Button } from '@/components/ui/button'
import { IconBadge } from '@/components/ui/icon-badge'
import { useNotifications } from '@/hooks/use-notifications'
import { toIntlLocale } from '@/i18n/languages'
import { getAnnouncementKey } from '@/lib/announcement-key'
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
 * - Height / scrolling: outer `max-h-[min(86dvh,var(--dialog-available-height))]`
 *   with `overflow-hidden`; the body uses `contentHeight='min(56dvh, 460px)'`,
 *   so `Dialog` renders a fixed-height scroll area (`h-[var(--dialog-content-height)]`,
 *   `overflow-y-auto overscroll-contain`) while header/footer stay pinned
 *   (`flex-shrink-0`).
 * - Radius / shadow: inherits `rounded-xl` from `ui/dialog.tsx` (1.4rem with the
 *   current `--radius: 1rem` theme token), plus `shadow-2xl shadow-black/10`
 *   (`dark:shadow-black/50`); the base `ring-1 ring-foreground/10` stays.
 * - Padding: header `px-5 py-4 pr-12 sm:px-6` (right padding clears the default
 *   close button), body `px-5 py-4 sm:px-6`, footer `px-4 py-3 sm:px-6 sm:py-4`.
 * - Type scale: title `text-base font-semibold leading-tight sm:text-lg`;
 *   description `text-xs sm:text-sm`; announcement body `text-sm leading-relaxed`;
 *   extra notes `text-xs text-muted-foreground`; meta row `text-xs
 *   text-muted-foreground tabular-nums`.
 * - Actions: desktop row `sm:justify-between` (secondary outline "Don't show
 *   again today" left, primary "Got it" right); mobile keeps DialogFooter's
 *   `flex-col-reverse` with both buttons `w-full`, primary on top.
 * - Theme: semantic tokens only (`bg-popover`, `border-border`, `bg-muted/30`,
 *   `text-muted-foreground`); dark mode only adjusts shadow opacity.
 */
const AUTO_OPENED_STORAGE_KEY = 'announcements-dialog:auto-opened'

type AnnouncementRecord = Record<string, unknown>

function readAutoOpenedSignature(): string {
  try {
    return window.sessionStorage.getItem(AUTO_OPENED_STORAGE_KEY) ?? ''
  } catch {
    // Storage can be blocked in private browsing; fall back to always prompting.
    return ''
  }
}

function rememberAutoOpenedSignature(signature: string) {
  try {
    window.sessionStorage.setItem(AUTO_OPENED_STORAGE_KEY, signature)
  } catch {
    // Storage can be blocked in private browsing; the dialog still works.
  }
}

function getText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
 * Meta time: relative ("2 hours ago") followed by the absolute local timestamp,
 * matching the bell popover's time phrasing. Invalid or missing dates render
 * nothing so a malformed entry never shows "Invalid Date".
 */
function formatAnnouncementTime(
  publishDate: unknown,
  locale: Intl.LocalesArgument
): string {
  const raw = getText(publishDate)
  if (!raw) return ''

  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return ''

  const relative = formatTimestampRelative(
    date.getTime(),
    'milliseconds',
    locale
  )
  return `${relative} • ${formatDateTimeObject(date)}`
}

type AnnouncementsDialogContentProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  loading: boolean
  /** All announcements in the current window (used to tell empty vs all-read apart). */
  announcements: AnnouncementRecord[]
  /** Only the announcements not yet present in `readAnnouncementKeys`. */
  unreadAnnouncements: AnnouncementRecord[]
  onDismissToday: () => void
}

/**
 * Pure presentation of the announcements dialog: loading, empty announcements,
 * no-unread and populated list states. Exported so state coverage can render it
 * directly without driving the auto-open effect.
 */
export function AnnouncementsDialogContent(
  props: AnnouncementsDialogContentProps
) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const hasAnnouncements = props.announcements.length > 0
  const hasUnread = props.unreadAnnouncements.length > 0

  let content: ReactNode
  if (props.loading) {
    content = <LoadingState className='min-h-[200px]' />
  } else if (!hasAnnouncements) {
    content = (
      <div className='flex flex-1 items-center justify-center'>
        <EmptyState
          icon={Megaphone}
          title={t('No system announcements')}
          className='min-h-[200px]'
        />
      </div>
    )
  } else if (!hasUnread) {
    content = (
      <div className='flex flex-1 items-center justify-center'>
        <EmptyState
          icon={CheckCheck}
          title={t('No unread announcements')}
          className='min-h-[200px]'
        />
      </div>
    )
  } else {
    content = (
      <div className='divide-y divide-border/60'>
        {props.unreadAnnouncements.map((item, index) => {
          const key = getAnnouncementKey(item) || `announcement-${index}`
          const contentText = getText(item.content)
          const extraText = getText(item.extra)
          const type = getText(item.type) || undefined
          const timeText = formatAnnouncementTime(item.publishDate, locale)

          return (
            <article
              key={key}
              className='py-4 first:pt-0 last:pb-0'
              data-slot='announcement-item'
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
                  <div className='flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground'>
                    <span className='font-medium'>
                      {t('System Announcements')}
                    </span>
                    {timeText ? (
                      <>
                        <span aria-hidden='true'>•</span>
                        <span className='tabular-nums'>{timeText}</span>
                      </>
                    ) : null}
                  </div>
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
      onOpenChange={props.onOpenChange}
      title={
        <span className='flex items-center gap-2.5'>
          <IconBadge tone='warning' size='sm'>
            <Megaphone />
          </IconBadge>
          {t('System Announcements')}
        </span>
      }
      description={t('Latest platform updates and notices')}
      contentClassName='flex max-h-[min(86dvh,var(--dialog-available-height))] flex-col gap-0 overflow-hidden p-0 shadow-2xl shadow-black/10 max-sm:w-[calc(100vw-1.5rem)] max-sm:max-w-[calc(100vw-1.5rem)] sm:max-w-xl sm:p-0 dark:shadow-black/50'
      headerClassName='flex-shrink-0 gap-1 border-b border-border/60 px-5 py-4 pr-12 sm:px-6'
      titleClassName='text-base font-semibold leading-tight sm:text-lg'
      descriptionClassName='text-xs text-muted-foreground sm:text-sm'
      bodyClassName='flex min-h-full flex-col px-5 py-4 sm:px-6'
      footerClassName='mx-0 mb-0 flex-shrink-0 gap-2 border-t border-border/60 bg-muted/30 px-4 py-3 sm:mx-0 sm:mb-0 sm:justify-between sm:px-6 sm:py-4'
      contentHeight='min(56dvh, 460px)'
      footer={
        <>
          <Button
            type='button'
            variant='outline'
            className='w-full sm:w-auto'
            onClick={props.onDismissToday}
          >
            {t("Don't show again today")}
          </Button>
          <Button
            type='button'
            className='w-full sm:w-auto'
            onClick={() => props.onOpenChange(false)}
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
 * Auto-open contract: opens once when (a) status loading finished, (b) there is
 * at least one unread announcement in the 20-item window, (c) `closedUntilDate`
 * is not today, and (d) this browser session has not auto-opened for the same
 * unread signature (kept in sessionStorage so a refresh before closing does not
 * prompt again).
 *
 * Read marking happens only on close (Got it / X / Esc / backdrop) and on
 * "Don't show again today"; merely opening the dialog writes nothing.
 */
export function AnnouncementsDialog() {
  const { announcements, loading } = useNotifications()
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

  const unreadAnnouncements = useMemo(
    () =>
      announcements.filter(
        (item) => !readAnnouncementKeys.includes(getAnnouncementKey(item))
      ),
    [announcements, readAnnouncementKeys]
  )

  useEffect(() => {
    if (loading || open) return
    if (unreadAnnouncements.length === 0) return
    if (closedUntilDate === new Date().toDateString()) return

    const signature = unreadAnnouncements
      .map((item) => getAnnouncementKey(item))
      .join('|')
    if (readAutoOpenedSignature() === signature) return

    rememberAutoOpenedSignature(signature)
    // The dialog can only be opened once status data arrives; there is no
    // user event to derive this open state from during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(true)
  }, [loading, open, unreadAnnouncements, closedUntilDate])

  const markUnreadAsRead = () => {
    if (unreadAnnouncements.length === 0) return
    markAnnouncementsRead(
      unreadAnnouncements.map((item) => getAnnouncementKey(item))
    )
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setOpen(true)
      return
    }
    markUnreadAsRead()
    setOpen(false)
  }

  const handleDismissToday = () => {
    setClosedUntilDate(new Date().toDateString())
    markUnreadAsRead()
    setOpen(false)
  }

  return (
    <AnnouncementsDialogContent
      open={open}
      onOpenChange={handleOpenChange}
      loading={loading}
      announcements={announcements}
      unreadAnnouncements={unreadAnnouncements}
      onDismissToday={handleDismissToday}
    />
  )
}
