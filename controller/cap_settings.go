package controller

import "strings"

// capAPIEndpoint builds the widget endpoint capd expects: <endpoint>/<siteKey>/.
// The trailing slash is required by the cap-widget component. An empty result
// means Cap is not configured yet.
func capAPIEndpoint(endpoint, siteKey string) string {
	endpoint = strings.TrimRight(strings.TrimSpace(endpoint), "/")
	siteKey = strings.TrimSpace(siteKey)
	if endpoint == "" || siteKey == "" {
		return ""
	}
	return endpoint + "/" + siteKey + "/"
}

// capAssetBase returns the URL base of the widget assets served by capd
// (cap_wasm_bg.wasm, hashwx.wasm, pako_inflate.min.js). Empty when capd is not
// configured.
func capAssetBase(endpoint string) string {
	endpoint = strings.TrimRight(strings.TrimSpace(endpoint), "/")
	if endpoint == "" {
		return ""
	}
	return endpoint + "/assets/"
}
