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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { STATUS_QUERY_KEY } from '@/lib/status-query'
import { useNotificationStore } from '@/stores/notification-store'

import { AnnouncementsPanel } from '../announcements-panel'

// jsdom lacks the Web Animations API that Base UI's ScrollArea waits on.
const getAnimationsDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'getAnimations'
)

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
    configurable: true,
    value: () => [],
  })
})

afterAll(() => {
  if (getAnimationsDescriptor) {
    Object.defineProperty(
      HTMLElement.prototype,
      'getAnimations',
      getAnimationsDescriptor
    )
    return
  }
  Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
})

const announcements = [
  {
    id: 7,
    content: 'Scheduled maintenance on Friday',
    publishDate: '2026-12-29T08:00:00.000Z',
    type: 'warning',
    extra: 'Expect brief downtime',
  },
  {
    content: 'New model released without an id',
    publishDate: '2026-12-28T08:00:00.000Z',
    type: 'success',
  },
]

function renderPanel(items: Record<string, unknown>[] = announcements) {
  const queryClient = new QueryClient()
  queryClient.setQueryData(STATUS_QUERY_KEY, {
    announcements_enabled: true,
    announcements: items,
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <AnnouncementsPanel />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  window.localStorage.clear()
  useNotificationStore.setState({
    lastReadNotice: '',
    readAnnouncementKeys: [],
    closedUntilDate: null,
  })
})

afterEach(() => {
  cleanup()
  useNotificationStore.setState({
    lastReadNotice: '',
    readAnnouncementKeys: [],
    closedUntilDate: null,
  })
  window.localStorage.clear()
})

describe('AnnouncementsPanel read tracking', () => {
  test('clicking an announcement with an id marks id key read and opens details', async () => {
    const user = userEvent.setup()
    renderPanel()

    const item = await screen.findByRole('button', {
      name: /Scheduled maintenance on Friday/,
    })
    await user.click(item)

    expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
      'id:7'
    )
    expect(
      screen.getByRole('dialog', { name: 'Announcement Details' })
    ).toBeInTheDocument()
  })

  test('clicking an announcement without an id marks a content hash key read', async () => {
    const user = userEvent.setup()
    renderPanel([announcements[1]])

    const item = await screen.findByRole('button', {
      name: /New model released without an id/,
    })
    await user.click(item)

    const keys = useNotificationStore.getState().readAnnouncementKeys
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatch(/^hash:/)
    expect(
      screen.getByRole('dialog', { name: 'Announcement Details' })
    ).toBeInTheDocument()
  })
})
