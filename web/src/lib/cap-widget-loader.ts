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

let assetsConfigured = false
let capWidgetModule: Promise<unknown> | null = null

/**
 * Point cap-widget at the self-hosted wasm files served by capd, so visitors
 * in mainland China never fall back to jsDelivr. Must run before cap-widget
 * is imported: the module prefetches the wasm at load time. Runs once — the
 * first non-empty assetBase wins.
 */
export function configureCapAssets(assetBase?: string): void {
  if (assetsConfigured || typeof window === 'undefined') return
  const base = assetBase?.trim()
  if (!base) return
  const normalized = base.endsWith('/') ? base : `${base}/`
  window.CAP_CUSTOM_WASM_URL = `${normalized}cap_wasm_bg.wasm`
  window.CAP_CUSTOM_HASHWX_URL = `${normalized}hashwx.wasm`
  window.CAP_PAKO_URL = `${normalized}pako_inflate.min.js`
  assetsConfigured = true
}

/** Load the cap-widget module, configuring self-hosted assets first. */
export function loadCapWidget(assetBase?: string): Promise<unknown> {
  configureCapAssets(assetBase)
  if (!capWidgetModule) {
    // Dynamic import so the window.CAP_CUSTOM_* URLs are set before the
    // module evaluates and starts fetching the wasm solver.
    capWidgetModule = import('cap-widget')
  }
  return capWidgetModule
}
