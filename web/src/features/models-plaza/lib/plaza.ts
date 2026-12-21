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
import type { PricingData, PricingVendor } from '@/features/pricing/types'

import type {
  PlazaModel,
  PlazaPerfChannel,
  PlazaPerfGroup,
  PlazaPerfMap,
  PlazaPerfModel,
  PlazaPerfValue,
} from '../types'

const VENDOR_RULES: [RegExp, string][] = [
  [/claude/i, 'Anthropic'],
  [/gpt|o[134]|chatgpt/i, 'OpenAI'],
  [/gemini/i, 'Google'],
  [/grok/i, 'xAI'],
  [/deepseek/i, 'DeepSeek'],
  [/qwen|qwq|qvq|tongyi/i, '通义千问'],
  [/glm|zhipu|chatglm/i, '智谱'],
  [/doubao|seed-?oss|bytedance/i, '字节跳动'],
  [/moonshot|kimi/i, 'Moonshot'],
  [/minimax|abab/i, 'MiniMax'],
  [/mistral|mixtral|codestral/i, 'Mistral'],
  [/llama|meta-/i, 'Meta'],
]

/** Build a vendor-id lookup from the pricing response. */
export function buildVendorNames(
  vendors: PricingVendor[] | null | undefined
): Record<number, string> {
  const map: Record<number, string> = {}
  ;(vendors ?? []).forEach((vendor) => {
    if (vendor && typeof vendor.id === 'number') {
      map[vendor.id] = vendor.name
    }
  })
  return map
}

/** Resolve a model's vendor from vendor_id, then name heuristics, then the fallback label. */
export function resolveVendorOf(
  model: { model_name?: string; vendor_id?: number | null },
  vendorNames: Record<number, string>,
  otherLabel: string
): string {
  const id = model.vendor_id
  if (id != null && vendorNames[id]) return vendorNames[id]
  const name = model.model_name ?? ''
  for (const [pattern, label] of VENDOR_RULES) {
    if (pattern.test(name)) return label
  }
  return otherLabel
}

/** Enrich pricing models with their vendor label and usable group list. */
export function toPlazaModels(
  pricing: PricingData | undefined,
  otherLabel: string
): PlazaModel[] {
  if (!pricing) return []
  const vendorNames = buildVendorNames(pricing.vendors)
  return (pricing.data ?? []).map((model) => {
    const enableGroups = model.enable_groups ?? []
    return {
      ...model,
      vendor: resolveVendorOf(model, vendorNames, otherLabel),
      groups: enableGroups.length ? enableGroups : ['default'],
    }
  })
}

/** Distinct groups from group_ratio, then any group seen on a model. */
export function collectGroupNames(
  models: PlazaModel[],
  groupRatio: Record<string, number>
): string[] {
  const out = Object.keys(groupRatio ?? {})
  models.forEach((model) => {
    model.groups.forEach((group) => {
      if (!out.includes(group)) out.push(group)
    })
  })
  return out
}

/** Group multiplier for a group; missing or non-positive ratios count as 1. */
export function getGroupRatio(
  groupRatio: Record<string, number>,
  group: string
): number {
  const ratio = groupRatio?.[group]
  return typeof ratio === 'number' && ratio > 0 ? ratio : 1
}

/** Vendors ordered by model count (descending), then by display name. */
export function listVendors(
  models: PlazaModel[],
  locale?: string
): Array<[string, PlazaModel[]]> {
  const map = new Map<string, PlazaModel[]>()
  models.forEach((model) => {
    const list = map.get(model.vendor)
    if (list) list.push(model)
    else map.set(model.vendor, [model])
  })
  return [...map.entries()].sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length
    return a[0].localeCompare(b[0], locale)
  })
}

/** Groups that have at least one model under the given vendor, preserving group order. */
export function groupsForVendor(
  models: PlazaModel[],
  allGroups: string[],
  vendor: string
): string[] {
  const used = new Set<string>()
  models.forEach((model) => {
    if (vendor && model.vendor !== vendor) return
    model.groups.forEach((group) => used.add(group))
  })
  return allGroups.filter((group) => used.has(group))
}

/** Number of models in a vendor that belong to a group. */
export function groupModelCount(
  models: PlazaModel[],
  vendor: string,
  group: string
): number {
  return models.filter(
    (model) =>
      (!vendor || model.vendor === vendor) && model.groups.includes(group)
  ).length
}

/** Number of models supplied by a vendor. */
export function vendorModelCount(models: PlazaModel[], vendor: string): number {
  return models.filter((model) => model.vendor === vendor).length
}

/** Pick the group with the most models within the given candidates. */
export function pickBestGroup(
  models: PlazaModel[],
  candidates: string[],
  vendor: string
): string {
  let best = candidates[0] ?? 'default'
  let top = -1
  candidates.forEach((group) => {
    const count = groupModelCount(models, vendor, group)
    if (count > top) {
      top = count
      best = group
    }
  })
  return best
}

/** Resolve a preferred group for a vendor, falling back to that vendor's best group. */
export function resolveGroupForVendor(
  models: PlazaModel[],
  allGroups: string[],
  vendor: string,
  preferred: string
): string {
  const available = groupsForVendor(models, allGroups, vendor)
  if (!available.length) {
    if (preferred && allGroups.includes(preferred)) return preferred
    return allGroups[0] ?? 'default'
  }
  if (preferred && available.includes(preferred)) return preferred
  return pickBestGroup(models, available, vendor)
}

/**
 * Resolve the effective vendor/group selection from URL parameters.
 * Invalid or missing values collapse to the first vendor and its best group.
 */
export function resolveSelection(
  models: PlazaModel[],
  allGroups: string[],
  vendorParam: string | undefined,
  groupParam: string | undefined,
  locale?: string
): { vendor: string; group: string } {
  const vendors = listVendors(models, locale)
  const validVendor = vendors.some(([vendor]) => vendor === vendorParam)
  const vendor = validVendor ? (vendorParam ?? '') : (vendors[0]?.[0] ?? '')
  let group = groupParam && allGroups.includes(groupParam) ? groupParam : ''
  if (vendor) {
    const available = groupsForVendor(models, allGroups, vendor)
    if (!available.length) {
      group = group || allGroups[0] || 'default'
    } else if (!available.includes(group)) {
      group = pickBestGroup(models, available, vendor)
    }
  } else if (!group) {
    group = pickBestGroup(models, allGroups, '')
  }
  return { vendor, group: group || 'default' }
}

/** Filter models by group, vendor and free-text query (name, vendor or group label). */
export function filterModels(
  models: PlazaModel[],
  options: {
    group: string
    vendor: string
    query: string
    groupLabel: (group: string) => string
  }
): PlazaModel[] {
  const q = options.query.trim().toLowerCase()
  return models.filter((model) => {
    if (options.group && !model.groups.includes(options.group)) return false
    if (options.vendor && model.vendor !== options.vendor) return false
    if (!q) return true
    const haystack =
      `${model.model_name} ${model.vendor} ${model.groups
        .map((group) => options.groupLabel(group))
        .join(' ')}`.toLowerCase()
    return haystack.includes(q)
  })
}

/** Order cards by vendor tab order, then model name (independent of price). */
export function sortModelsForDisplay(
  models: PlazaModel[],
  vendors: Array<[string, PlazaModel[]]>,
  locale?: string
): PlazaModel[] {
  const order = new Map(vendors.map(([name], index) => [name, index]))
  return [...models].sort((a, b) => {
    const ai = order.get(a.vendor) ?? Number.MAX_SAFE_INTEGER
    const bi = order.get(b.vendor) ?? Number.MAX_SAFE_INTEGER
    if (ai !== bi) return ai - bi
    return a.model_name.localeCompare(b.model_name, locale)
  })
}

/** Build a model_name lookup from the perf summary list. */
export function toPerfMap(
  models: PlazaPerfModel[] | null | undefined
): PlazaPerfMap {
  const map: PlazaPerfMap = {}
  ;(models ?? []).forEach((model) => {
    if (model?.model_name) map[model.model_name] = model
  })
  return map
}

/** Perf metrics for a model, preferring the selected group when present. */
export function perfFor(
  perf: PlazaPerfMap,
  modelName: string,
  group: string
): PlazaPerfValue {
  const row = perf[modelName]
  if (!row) {
    return {
      success_rate: null,
      avg_ttft_ms: null,
      avg_latency_ms: null,
      avg_tps: null,
      request_count: null,
      channels: null,
      scoped: 'site',
    }
  }
  const groups = row.groups
  let groupRow: PlazaPerfGroup | undefined
  if (Array.isArray(groups)) {
    groupRow = groups.find(
      (entry) => entry.group === group || entry.group_name === group
    )
  } else if (groups && typeof groups === 'object') {
    groupRow = groups[group]
  }
  if (groupRow) {
    return {
      success_rate: groupRow.success_rate ?? null,
      avg_ttft_ms: groupRow.avg_ttft_ms ?? groupRow.ttft_ms ?? null,
      avg_latency_ms: groupRow.avg_latency_ms ?? null,
      avg_tps: groupRow.avg_tps ?? null,
      request_count: groupRow.request_count ?? null,
      channels: groupRow.channels ?? row.channels ?? null,
      scoped: 'group',
    }
  }
  return {
    success_rate: row.success_rate ?? null,
    avg_ttft_ms: row.avg_ttft_ms ?? row.ttft_ms ?? null,
    avg_latency_ms: row.avg_latency_ms ?? null,
    avg_tps: row.avg_tps ?? null,
    request_count: row.request_count ?? null,
    channels: row.channels ?? null,
    scoped: 'site',
  }
}

/** Every channel entry reported for a model, from model-level or group-level rows. */
export function allChannelsFor(
  perf: PlazaPerfMap,
  modelName: string
): PlazaPerfChannel[] {
  const row = perf[modelName]
  if (!row) return []
  if (row.channels?.length) return row.channels
  const groups = row.groups
  const out: PlazaPerfChannel[] = []
  if (Array.isArray(groups)) {
    groups.forEach((groupRow) => {
      ;(groupRow.channels ?? []).forEach((channel) => out.push(channel))
    })
  } else if (groups && typeof groups === 'object') {
    Object.values(groups).forEach((groupRow) => {
      ;(groupRow.channels ?? []).forEach((channel) => out.push(channel))
    })
  }
  return out
}
