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

import type { PricingModel } from '@/features/pricing/types'

import { formatPlazaMoney } from './format'

type ConditionClass = 'base' | 'time' | 'threshold' | 'spec' | 'call' | 'other'

type LinearPrice = {
  in: number
  out: number
  cacheRead: number
  cacheWrite: number
  units: Record<string, number>
  fixed: number | null
}

type ParsedTier = {
  name: string
  lin: LinearPrice
}

type ParsedBranch = {
  cond: string
  tier: ParsedTier
}

type ParsedExpr = {
  branches?: ParsedBranch[]
  tiers?: ParsedTier[]
  mults: { cond: string; m: number }[]
}

export type PlazaPriceCondition = {
  key: string
  label: string
  cond: string | null
  cls: ConditionClass
  kind: 'token' | 'call' | 'disc'
  in?: number
  out?: number
  cR?: number
  cW?: number
  fixed?: number | null
  units?: { k: string; v: number }[]
  mult?: number
}

export type PlazaPriceCell = {
  in: number | null
  out: number | null
  cR: number | null
  cW: number | null
  hasCache: boolean
  text?: string
  unit?: string
  unitPrice?: number
  sort: number
}

const COND_CLS_ORDER: Record<ConditionClass, number> = {
  base: 0,
  time: 1,
  threshold: 2,
  spec: 3,
  call: 4,
  other: 5,
}

const UNIT_LABEL_KEYS: Record<string, string> = {
  image_count: 'image',
  seconds: 'seconds',
  input_images: 'input images',
  input_video_seconds: 'input video seconds',
  video_seconds: 'video seconds',
}

function unwrap(str: string): string {
  let s = str.trim()
  for (;;) {
    if (!(s.startsWith('(') && s.endsWith(')'))) break
    let depth = 0
    let ok = true
    for (let i = 0; i < s.length; i++) {
      const ch = s[i]
      if (ch === '(') depth++
      else if (ch === ')') {
        depth--
        if (depth === 0 && i !== s.length - 1) {
          ok = false
          break
        }
      }
    }
    if (!ok) break
    s = s.slice(1, -1).trim()
  }
  return s
}

function splitTop(str: string, sep: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of str) {
    if (ch === '(') depth++
    else if (ch === ')') depth--
    if (ch === sep && depth === 0) {
      out.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur.trim())
  return out.filter(Boolean)
}

function topIdx(str: string, target: string): number {
  let depth = 0
  for (let i = 0; i < str.length; i++) {
    const ch = str[i]
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === target && depth === 0) return i
  }
  return -1
}

function parseLinear(body: string): LinearPrice {
  const out: LinearPrice = {
    in: 0,
    out: 0,
    cacheRead: 0,
    cacheWrite: 0,
    units: {},
    fixed: null,
  }
  splitTop(body, '+').forEach((term) => {
    const t = term.trim()
    if (t.startsWith('fixed(')) {
      const value = Number.parseFloat(
        unwrap(t.slice(6).replace(/\)+$/, ''))
      )
      if (!Number.isNaN(value)) out.fixed = value
      return
    }
    if (t.startsWith('u(')) {
      const m = t.match(/u\("([^"]+)"\)\s*\*\s*([\d.]+)/)
      if (m) out.units[m[1]] = Number.parseFloat(m[2])
      return
    }
    const m = t.match(/^([a-zA-Z0-9_]+)\s*\*\s*([\d.]+)$/)
    if (!m) return
    const k = m[1]
    const v = Number.parseFloat(m[2])
    if (k === 'p') out.in = v
    else if (k === 'c') out.out = v
    else if (k === 'cr') out.cacheRead = v
    else if (k === 'cw') out.cacheWrite = v
  })
  return out
}

function parseTier(str: string): ParsedTier {
  const s = unwrap(str)
  const m = s.match(/^tier\("([^"]*)"\s*,/)
  const name = m ? m[1] : 'base'
  const comma = s.indexOf(',')
  const body = s
    .slice(m ? m[0].length : comma + 1)
    .replace(/\)\s*$/, '')
  return { name, lin: parseLinear(body) }
}

function parseExpr(expr: string): ParsedExpr {
  const s = unwrap(expr)
  const q = topIdx(s, '?')
  if (q !== -1 && /tier\(/.test(s)) {
    const cond = s.slice(0, q).trim()
    const rest = s.slice(q + 1)
    const c = topIdx(rest, ':')
    const branches: ParsedBranch[] = [
      { cond, tier: parseTier(unwrap(rest.slice(0, c))) },
    ]
    const expand = (x: string) => {
      const u = unwrap(x)
      if (topIdx(u, '?') !== -1) {
        const P = parseExpr(u)
        ;(P.branches ?? []).forEach((b) => branches.push(b))
      } else {
        branches.push({ cond: '否则', tier: parseTier(u) })
      }
    }
    expand(rest.slice(c + 1))
    return { branches, mults: [] }
  }
  const tiers: ParsedTier[] = []
  const mults: { cond: string; m: number }[] = []
  splitTop(s, '*').forEach((f) => {
    const fu = unwrap(f)
    if (fu.includes('tier(')) {
      tiers.push(parseTier(fu))
      return
    }
    const k = topIdx(fu, '?')
    if (k === -1) return
    const cond = fu.slice(0, k).trim()
    const rest = fu.slice(k + 1)
    const c = topIdx(rest, ':')
    const val = Number.parseFloat(unwrap(c === -1 ? rest : rest.slice(0, c)))
    if (!Number.isNaN(val)) mults.push({ cond, m: val })
  })
  return { tiers, mults }
}

function padHour(n: number): string {
  return `${String(n).padStart(2, '0')}:00`
}

function hourLabel(cond: string, t: TFunction): string | null {
  const hrs = [
    ...cond.matchAll(/hour\("([^"]+)"\)\s*(>=|<=|>|<)\s*(\d+)/g),
  ].map((m) => ({ op: m[2], v: Number(m[3]) }))
  if (!hrs.length) return null
  const ge = hrs
    .filter((h) => h.op === '>=' || h.op === '>')
    .map((h) => h.v)
  const lt = hrs
    .filter((h) => h.op === '<' || h.op === '<=')
    .map((h) => h.v)
  let txt: string | null = null
  if (cond.includes('||') && ge.length && lt.length) {
    txt = t('{{start}}–next day {{end}}', {
      start: padHour(lt[0]),
      end: padHour(ge[0]),
    })
  } else if (ge.length && lt.length) {
    txt = `${padHour(ge[0])}–${padHour(lt[0])}`
  } else if (ge.length) {
    txt = t('From {{time}}', { time: padHour(ge[0]) })
  } else if (lt.length) {
    txt = `00:00–${padHour(lt[0])}`
  }
  if (!txt) return null
  let day = ''
  if (/weekday/.test(cond)) {
    if (
      /(>=|==)\s*1/.test(cond) &&
      /(<=\s*5|<\s*6)/.test(cond)
    ) {
      day = `${t('Workday')} `
    } else if (/(>=|==)\s*6/.test(cond)) {
      day = `${t('Weekend')} `
    }
  }
  return day + txt
}

function condLabel(cond: string | null, t: TFunction): string | null {
  if (!cond || cond === '否则') return null
  const h = hourLabel(cond, t)
  if (h) return h
  const tag = cond.match(/^\s*([pc])\s*(==|>=|<=|>|<)\s*(\d+)\s*$/)
  if (tag) {
    const who = tag[1] === 'p' ? t('Input') : t('Output')
    const num = Number(tag[3])
    const sz = num >= 1000 ? `${Math.round(num / 1000)}K` : String(num)
    const opMap: Record<string, string> = {
      '<': '<',
      '<=': '≤',
      '>': '>',
      '>=': '≥',
      '==': '=',
    }
    return `${who} ${opMap[tag[2]]} ${sz}`
  }
  const unit = cond.match(/u\("([^"]+)"\)\s*==\s*"([^"]+)"/)
  if (unit) return unit[2]
  return null
}

function unitLabel(key: string, t: TFunction): string {
  const labelKey = UNIT_LABEL_KEYS[key]
  return labelKey ? t(labelKey) : key
}

/* ---------- 排序与命名规则（集中于此，如需调整只改这里） ---------- */

/**
 * 规格档位名里的数值（480P→480、4K→4000、1080p→1080），用于固定排序。
 */
function specOrd(name: string): number {
  const m = String(name).match(/(\d+(?:\.\d+)?)\s*([kKpP])?/)
  if (!m) return 0
  const value = Number.parseFloat(m[1])
  return /k/i.test(m[2] ?? '') ? value * 1000 : value
}

/** 时段起始小时（00:00 起 → 0），用于固定排序。 */
function hourOrd(label: string): number {
  const m = String(label).match(/(\d{1,2}):(\d{2})/)
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0
}

/** 输入阈值：≤ 型排前、> 型排后。 */
function thresOrd(cond: string | null): number {
  const m = String(cond ?? '').match(/^\s*([pc])\s*(<=|<|>=|>|==)\s*(\d+)\s*$/)
  if (!m) return 0
  const n = Number(m[3])
  return /^[<]/.test(m[2]) ? -n : n
}

function condSortKey(
  c: PlazaPriceCondition,
  index: number,
  t: TFunction
): [number, number, number] {
  const cls = COND_CLS_ORDER[c.cls] ?? 9
  let sub = 0
  if (c.cls === 'time') {
    const label = c.label.replace(
      new RegExp(`^${escapeRegExp(t('Time slot'))}\\s*`),
      ''
    )
    sub = hourOrd(label)
  } else if (c.cls === 'threshold') sub = thresOrd(c.cond)
  else if (c.cls === 'spec') sub = specOrd(c.label)
  return [cls, sub, index]
}

function escapeRegExp(str: string): string {
  return str.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function tierToCond(
  tier: ParsedTier,
  label: string,
  cond: string | null,
  cls: ConditionClass | undefined
): PlazaPriceCondition | null {
  const lin = tier.lin
  const crv = lin.cacheRead || 0
  const cwv = lin.cacheWrite || 0
  if (lin.in > 0 || lin.out > 0) {
    return {
      key: label,
      label,
      cond,
      cls: cls ?? 'base',
      kind: 'token',
      in: lin.in,
      out: lin.out,
      cR: crv,
      cW: cwv,
    }
  }
  if (lin.fixed != null && !Object.keys(lin.units).length) {
    return {
      key: label,
      label,
      cond,
      cls: cls && cls !== 'base' ? cls : 'call',
      kind: 'call',
      fixed: lin.fixed,
      units: [],
    }
  }
  const units = Object.entries(lin.units).map(([k, v]) => ({ k, v }))
  if (lin.fixed != null || units.length) {
    return {
      key: label,
      label,
      cond,
      cls: cls && cls !== 'base' ? cls : 'call',
      kind: 'call',
      fixed: lin.fixed,
      units,
    }
  }
  return null
}

/** 返回该模型全部价格条件（官方价，未乘分组倍率），第一个恒为标准价。 */
export function modelConds(
  model: PricingModel,
  t: TFunction
): PlazaPriceCondition[] {
  const out: PlazaPriceCondition[] = []
  const expr = model.billing_expr ?? ''
  const tiered = model.billing_mode === 'tiered_expr' && Boolean(expr)

  if (!tiered) {
    if (model.quota_type === 1) {
      out.push({
        key: 'call',
        label: t('Per request'),
        cond: null,
        cls: 'call',
        kind: 'call',
        fixed: Number(model.model_price ?? 0),
        units: [],
      })
    } else {
      const inp = Number(model.model_ratio ?? 0) * 2
      const completions = Number(model.completion_ratio ?? 1)
      out.push({
        key: 'base',
        label: t('Standard price'),
        cond: null,
        cls: 'base',
        kind: 'token',
        in: inp,
        out: inp * completions,
      })
    }
    return out
  }

  const P = parseExpr(expr)
  if (P.branches) {
    P.branches.forEach((b) => {
      const hour = hourLabel(b.cond, t)
      const thr = condLabel(b.cond, t)
      const isThr = /^\s*[pc]\s*(==|>=|<=|>|<)/.test(b.cond || '')
      let cls: ConditionClass = 'base'
      if (hour) cls = 'time'
      else if (isThr) cls = 'threshold'
      else if (b.tier.name !== 'base') cls = 'spec'
      let lab = t('Other cases')
      if (hour) lab = `${t('Time slot')} ${hour}`
      else if (thr) lab = thr
      else if (b.tier.name !== 'base') lab = b.tier.name
      const c = tierToCond(b.tier, lab, b.cond, cls)
      if (c) out.push(c)
    })
  } else {
    ;(P.tiers ?? []).forEach((tier) => {
      const cls: ConditionClass = tier.name !== 'base' ? 'spec' : 'base'
      const lab = tier.name !== 'base' ? tier.name : t('Standard price')
      const c = tierToCond(tier, lab, null, cls)
      if (c) out.push(c)
    })
  }

  // 时段倍率 → 独立条件（以标准价为基准）
  const ref = out.find((c) => c.kind === 'token' && !c.mult)
  P.mults.forEach((mu) => {
    const h = hourLabel(mu.cond, t)
    const lab = `${t('Time slot')} ${h ?? t('Discount time slot')}`
    if (ref) {
      out.push({
        key: lab,
        label: lab,
        cond: null,
        cls: 'time',
        mult: mu.m,
        kind: 'token',
        in: (ref.in ?? 0) * mu.m,
        out: (ref.out ?? 0) * mu.m,
        cR: (ref.cR ?? 0) * mu.m,
        cW: (ref.cW ?? 0) * mu.m,
      })
    } else {
      out.push({
        key: lab,
        label: lab,
        cond: null,
        cls: 'time',
        mult: mu.m,
        kind: 'disc',
      })
    }
  })

  // 固定顺序：类 → 类内序 → 原始书写顺序（不按价格排序）
  out.forEach((c) => {
    if (!c.cls) c.cls = 'other'
  })
  const keyed = out.map((c, i) => ({ c, k: condSortKey(c, i, t) }))
  keyed.sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2])
  const sorted = keyed.map((x) => x.c)

  const seen = new Set<string>()
  sorted.forEach((c, i) => {
    if (seen.has(c.label)) c.key = `${c.label}#${i}`
    seen.add(c.label)
  })
  return sorted
}

/** 按次/按量文案（会乘分组倍率）。 */
export function callText(
  c: PlazaPriceCondition,
  groupRatio: number,
  t: TFunction
): string {
  const parts = (c.units ?? []).map(
    (u) => `${formatPlazaMoney(u.v * groupRatio)} / ${unitLabel(u.k, t)}`
  )
  const head =
    c.fixed != null && c.fixed > 0
      ? `${formatPlazaMoney(c.fixed * groupRatio)} + `
      : ''
  return head + parts.join(' + ')
}

/** 某条件在某分组下的价格单元。 */
export function condCell(
  c: PlazaPriceCondition | undefined,
  groupRatio: number,
  t: TFunction
): PlazaPriceCell {
  if (!c) {
    return {
      in: null,
      out: null,
      cR: null,
      cW: null,
      hasCache: false,
      sort: 0,
    }
  }
  if (c.kind === 'token') {
    const inPrice = (c.in ?? 0) * groupRatio
    const outPrice = (c.out ?? 0) * groupRatio
    const cacheReadPrice = (c.cR ?? 0) * groupRatio
    const cacheWritePrice = (c.cW ?? 0) * groupRatio
    return {
      in: inPrice,
      out: outPrice > 0 ? outPrice : null,
      cR: cacheReadPrice > 0 ? cacheReadPrice : null,
      cW: cacheWritePrice > 0 ? cacheWritePrice : null,
      hasCache: (c.cR ?? 0) > 0 || (c.cW ?? 0) > 0,
      sort: inPrice,
    }
  }
  if (c.kind === 'call') {
    const units = c.units ?? []
    const unitPrice =
      (units.length ? units[0].v : (c.fixed ?? 0)) * groupRatio
    return {
      in: null,
      out: null,
      cR: null,
      cW: null,
      hasCache: false,
      text: callText(c, groupRatio, t),
      unit: units.length ? unitLabel(units[0].k, t) : t('Per request'),
      unitPrice,
      sort: unitPrice,
    }
  }
  return {
    in: null,
    out: null,
    cR: null,
    cW: null,
    hasCache: false,
    text: '—',
    sort: 0,
  }
}
