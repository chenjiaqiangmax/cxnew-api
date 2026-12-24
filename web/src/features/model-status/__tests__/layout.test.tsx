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
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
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
          group_ratio: 1,
          avg_tps: 42,
          models: [
            {
              model: 'acme-chat',
              request_count: 100,
              success_count: 99,
              success_rate: 99,
              avg_latency_ms: 1200,
              avg_ttft_ms: 300,
              avg_tps: 42.5,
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
          group_ratio: 1.5,
          avg_tps: 0,
          models: [
            {
              model: 'globex-chat',
              request_count: 0,
              success_count: 0,
              success_rate: 0,
              avg_latency_ms: 0,
              avg_ttft_ms: 0,
              avg_tps: 0,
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
  return [
    ...container.querySelectorAll<HTMLElement>('[data-slot=card]'),
  ].filter((card) => card.className.includes('@container/vendor'))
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

/** 按分组名取它的折叠按钮；找不到直接报错。 */
function groupToggle(container: HTMLElement, group: string): HTMLElement {
  const toggle = [...container.querySelectorAll<HTMLElement>('button')].find(
    (button) => button.textContent?.trim().startsWith(group)
  )
  if (!toggle) {
    throw new Error(`group toggle not found: ${group}`)
  }
  return toggle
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
    const flow = cards[0].parentElement
    expect(flow).toHaveClass('xl:columns-2', 'gap-x-2')
    expect(flow).not.toHaveClass('grid')
    // 每张卡片要避免被拆到两列里，并保留列内垂直间距。
    for (const card of cards) {
      expect(card).toHaveClass('break-inside-avoid', 'mb-2')
    }
    // 每个供应商恰好一张卡片，卡片里不能再嵌套同一层级的卡片。
    for (const card of cards) {
      expect(card.querySelectorAll('[data-slot=card]')).toHaveLength(0)
    }
  })

  it('groups each vendor card into a collapsed section per group by default', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    const acme = vendorCard(container, 'Acme')
    const sections = acme.querySelectorAll('section')
    expect(sections).toHaveLength(1)
    // 默认折叠：分组标题还在，但模型表不渲染，节省纵向空间。
    const toggle = groupToggle(acme, 'default')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(acme.querySelector('table')).toBeNull()
    // 供应商卡片里只应该有它自己的分组，不混入另一个供应商的分组。
    expect(acme.textContent).not.toContain('globex-chat')
  })

  it('renders vendor groups expanded without any vendor-level collapse control', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    const acme = vendorCard(container, 'Acme')
    // 供应商卡片头部只有标题与汇总文字，不再有折叠开关。
    const header = acme.querySelector('[data-slot=card-header]')
    expect(header?.querySelector('button')).toBeNull()
    expect(acme.querySelector('button[aria-expanded]')?.textContent).toContain(
      'default'
    )
    // 不经任何点击，卡片内已渲染出全部分组区块（分组自身仍是折叠的）。
    expect(acme.querySelectorAll('section')).toHaveLength(1)
  })

  it('expands the group on click and collapses it again on the second click', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    const acme = vendorCard(container, 'Acme')
    const toggle = groupToggle(acme, 'default')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const table = acme.querySelector('table')
    expect(table).not.toBeNull()
    expect(table?.textContent).toContain('acme-chat')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(acme.querySelector('table')).toBeNull()
  })

  it('keeps first-token and avg-latency columns visible on every vendor card width', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    const acme = vendorCard(container, 'Acme')
    fireEvent.click(groupToggle(acme, 'default'))
    const headers = [...acme.querySelectorAll('th')]
    const headerClass = (key: string) =>
      headers.find((th) => th.textContent === key)?.className ?? ''
    // 测试环境的 i18n 没有加载翻译，表头文本就是原始 key。
    expect(headerClass('Model Status: first token')).not.toContain('hidden')
    expect(headerClass('Model Status: avg latency')).not.toContain('hidden')
    expect(headerClass('Model Status: last check short')).not.toContain(
      'hidden'
    )
  })

  it('shows the vendor summary in the card header', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))
    const acme = vendorCard(container, 'Acme')
    expect(acme.textContent).toContain('Model Status: group count')
    expect(acme.textContent).toContain('Model Status: healthy count')
  })

  it('shows a status badge on the collapsed group row', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    // Acme/default 只有一个 99% 成功的模型 → 分组整体应为「可用」。
    const defaultToggle = groupToggle(vendorCard(container, 'Acme'), 'default')
    const badge = defaultToggle.querySelector('[data-slot=status-badge]')
    expect(badge).not.toBeNull()
    expect(badge?.textContent).toBe('Model Status: healthy')

    // Globex/vip 没有请求记录 → 无记录，而不是被当成不可用。
    const vipToggle = groupToggle(vendorCard(container, 'Globex'), 'vip')
    expect(
      vipToggle.querySelector('[data-slot=status-badge]')?.textContent
    ).toBe('Model Status: no record')
  })

  it('overrides the shared table row height so expanded rows stay compact', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    fireEvent.click(groupToggle(vendorCard(container, 'Acme'), 'default'))
    const table = vendorCard(container, 'Acme').querySelector('table')
    // 共享 TableBody 带 [&>tr]:h-15（60px），页面必须把它覆盖回自适应高度，
    // 否则每个模型行都会被撑到 60px，密度就回去了。
    expect(table?.className).toContain('[&_tbody>tr]:h-auto')
    expect(table?.className).toContain('[&_td]:text-[11px]!')
  })

  it('shows all four counts including zero and follows the visible models', async () => {
    const { container, getByRole } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))
    const totals = () =>
      [...container.querySelectorAll('[data-slot=card]')]
        .filter((card) => !card.className.includes('@container/vendor'))
        .map((card) => card.textContent)
    expect(totals()).toEqual([
      'Model Status: groups2',
      'Model Status: healthy models1',
      'Model Status: problem models0',
      'Model Status: no record models1',
    ])
    const search = getByRole('textbox', {
      name: 'Model Status: search placeholder',
    })
    fireEvent.change(search, { target: { value: 'ACME' } })
    expect(totals()).toEqual([
      'Model Status: groups1',
      'Model Status: healthy models1',
      'Model Status: problem models0',
      'Model Status: no record models0',
    ])
    fireEvent.change(search, { target: { value: 'missing-model' } })
    expect(vendorCards(container)).toHaveLength(0)
    fireEvent.click(
      getByRole('button', { name: 'Model Status: clear filters' })
    )
    expect(vendorCards(container)).toHaveLength(2)
    expect(totals()[0]).toBe('Model Status: groups2')
  })

  it('replaces the request count column with TPS from the API payload', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    const acme = vendorCard(container, 'Acme')
    fireEvent.click(groupToggle(acme, 'default'))
    const headers = [...acme.querySelectorAll('th')].map(
      (th) => th.textContent
    )
    expect(headers).toContain('Model Status: tps')
    expect(headers).not.toContain('Model Status: requests')
    expect(acme.querySelector('table')?.textContent).toContain('42.5 t/s')
  })

  it('shows the group ratio next to the group name', async () => {
    const { container } = renderPage()
    await waitFor(() => expect(vendorCards(container)).toHaveLength(2))

    const defaultToggle = groupToggle(vendorCard(container, 'Acme'), 'default')
    expect(defaultToggle.textContent).toContain('×1')

    // 非 1 的倍率按三位小数格式化，与模型广场同一口径。
    const vipToggle = groupToggle(vendorCard(container, 'Globex'), 'vip')
    expect(vipToggle.textContent).toContain('×1.5')
  })

  it('keeps totals in a compact two-by-two grid on phones and one row on desktop', async () => {
    const { findByText } = renderPage()
    const metric = (await findByText('Model Status: groups')).closest(
      '[data-slot=card]'
    )
    expect(metric?.parentElement).toHaveClass('grid-cols-2', 'lg:grid-cols-4')
    expect(metric).toHaveClass('py-1.5')
  })
})
