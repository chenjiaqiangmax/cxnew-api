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
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'vitest'

import { getAnnouncementKey } from '@/lib/announcement-key'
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
    publishDate: '2026-01-29T08:00:00.000Z',
    type: 'warning',
    extra: 'Expect brief downtime',
  },
  {
    content: 'New model released without an id',
    publishDate: '2026-01-28T08:00:00.000Z',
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

describe('AnnouncementsPanel read tracking and visual states', () => {
  test('clicking an announcement with an id marks its composite id+hash key read, updates unread indicators, and opens details', async () => {
    const user = userEvent.setup()
    renderPanel()

    expect(
      document.querySelector('[data-slot="panel-unread-count"]')
    ).toHaveTextContent('2')

    const item = await screen.findByRole('button', {
      name: /Scheduled maintenance on Friday/,
    })
    expect(item).toHaveAttribute('data-unread', 'true')

    await user.click(item)

    const expectedKey = getAnnouncementKey(announcements[0])
    expect(expectedKey).toMatch(/^id:7:/)
    expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
      expectedKey
    )
    expect(item).toHaveAttribute('data-unread', 'false')
    expect(
      document.querySelector('[data-slot="panel-unread-count"]')
    ).toHaveTextContent('1')
    expect(
      screen.getByRole('dialog', { name: /Announcement Details/ })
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
      screen.getByRole('dialog', { name: /Announcement Details/ })
    ).toBeInTheDocument()
  })

  test('hides future-scheduled announcements from the overview panel', () => {
    const future = {
      id: 50,
      content: 'Upcoming holiday schedule',
      publishDate: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      type: 'default',
    }
    renderPanel([announcements[0], future])

    expect(
      screen.getByText('Scheduled maintenance on Friday')
    ).toBeInTheDocument()
    expect(
      screen.queryByText('Upcoming holiday schedule')
    ).not.toBeInTheDocument()
  })
})
