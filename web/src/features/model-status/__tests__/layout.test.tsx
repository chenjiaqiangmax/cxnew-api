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
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'
import { api } from '@/lib/api'

import { ModelStatus } from '../index'
import type { ModelStatusData, ModelStatusResponse } from '../types'

const queryData: ModelStatusData = {
  window_start: 1,
  window_end: 2,
  generated_at: 3,
  metrics_enabled: true,
  vendors: [
    {
      vendor: 'Acme',
      groups: [
        {
          group: 'default',
          models: [
            {
              model: 'acme-chat',
              request_count: 100,
              success_count: 99,
              success_rate: 99,
              avg_latency_ms: 1200,
              avg_ttft_ms: 300,
              last_bucket_ts: 1760000000,
            },
          ],
        },
      ],
    },
    {
      vendor: 'Globex',
      groups: [
        {
          group: 'vip',
          models: [
            {
              model: 'globex-chat',
              request_count: 0,
              success_count: 0,
              success_rate: 0,
              avg_latency_ms: 0,
              avg_ttft_ms: 0,
              last_bucket_ts: 0,
            },
          ],
        },
      ],
    },
  ],
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <ModelStatus />
      </TooltipProvider>
    </QueryClientProvider>
  )
}

/** 找出所有「供应商卡片」：带 @container/vendor 标记的那层 Card。 */
function vendorCards(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[data-slot=card]')].filter(
    (card) => card.className.includes('@container/vendor')
  )
}

/** 按供应商名取它那张卡片；找不到直接抛错，让断言失败信息明确。 */
function vendorCard(container: HTMLElement, name: string): HTMLElement {
  const card = vendorCards(container).find((item) =>
    item.textContent?.includes(name)
  )
  if (!card) {
    throw new Error(`vendor card not found: ${name}`)
  }
  return card
}

// restoreMocks 在每个用例前恢复 spy，所以 mock 要放进 beforeEach 而不是 beforeAll。
beforeEach(() => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: queryData } satisfies ModelStatusResponse,
  })
})

afterEach(() => {
  cleanup()
})

describe('model status page layout', () => {
  it('lays vendor cards out two per row on wide screens and one per row on narrow screens', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    const cards = vendorCards(container)
    expect(cards[0].parentElement).toHaveClass(
      'grid',
      'grid-cols-1',
      'xl:grid-cols-2'
    )
    // 每个供应商恰好一张卡片，卡片里不能再嵌套同一层级的卡片。
    for (const card of cards) {
      expect(card.querySelectorAll('[data-slot=card]')).toHaveLength(0)
    }
  })

  it('groups each vendor card into a section per group with its model rows', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    const acme = vendorCard(container, 'Acme')
    const sections = acme.querySelectorAll('section')
    expect(sections).toHaveLength(1)
    expect(sections[0].textContent).toContain('default')
    expect(sections[0].textContent).toContain('acme-chat')
    // 供应商卡片里只应该有它自己的分组，不混入另一个供应商的分组。
    expect(acme.textContent).not.toContain('globex-chat')
  })

  it('hides secondary latency columns when the vendor card is narrow but keeps last check', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    const acme = vendorCard(container, 'Acme')
    const headers = [...acme.querySelectorAll('th')]
    const headerClass = (key: string) =>
      headers.find((th) => th.textContent === key)?.className ?? ''
    // 测试环境的 i18n 没有加载翻译，表头文本就是原始 key。
    expect(headerClass('Model Status: first token')).toContain('hidden')
    expect(headerClass('Model Status: avg latency')).toContain('hidden')
    expect(headerClass('Model Status: last check short')).not.toContain('hidden')
  })

  it('shows the vendor summary in the card header', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))
    const acme = vendorCard(container, 'Acme')
    expect(acme.textContent).toContain('Model Status: group count')
    expect(acme.textContent).toContain('Model Status: healthy count')
  })
})
