package system_setting

import (
	"encoding/base64"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	communityGroupSettingName = "community_group_setting"

	QQGroupNumberMaxRunes        = 32
	WeChatGroupQRCodeMaxBytes    = 1 << 20
	WeChatGroupQRCodeOptionKey   = "community_group_setting.wechat_group_qr_code"
	WeChatGroupQRCodeURLPath     = "/api/community_group/wechat_qrcode"
	communityGroupQRCodeDataHint = "data:image/"
)

// CommunityGroupSetting holds the admin-configured QQ group and WeChat group
// entries shown in the top navigation. WeChatGroupQRCode stores an image
// data URI so it lives in the same options table as every other setting.
type CommunityGroupSetting struct {
	QQGroupEnabled     bool   `json:"qq_group_enabled"`
	QQGroupNumber      string `json:"qq_group_number"`
	QQGroupShareURL    string `json:"qq_group_share_url"`
	WeChatGroupEnabled bool   `json:"wechat_group_enabled"`
	WeChatGroupQRCode  string `json:"wechat_group_qr_code"`
}

var communityGroupSetting = CommunityGroupSetting{}

func init() {
	config.GlobalConfig.Register(communityGroupSettingName, &communityGroupSetting)
}

func GetCommunityGroupSetting() *CommunityGroupSetting {
	return &communityGroupSetting
}

// IsHTTPURL reports whether value is an absolute http(s) URL with a host.
func IsHTTPURL(value string) bool {
	parsed, err := url.ParseRequestURI(strings.TrimSpace(value))
	if err != nil {
		return false
	}
	return (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Host != ""
}

// DecodeWeChatGroupQRCode decodes a stored QR code data URI into its declared
// media type and raw bytes. It rejects non-image data, SVG, oversized images
// and payloads whose content does not actually match the declared type.
func DecodeWeChatGroupQRCode(value string) (string, []byte, bool) {
	if !strings.HasPrefix(value, communityGroupQRCodeDataHint) {
		return "", nil, false
	}
	header, payload, ok := strings.Cut(value, ",")
	if !ok {
		return "", nil, false
	}
	mediaType, isBase64 := strings.CutPrefix(header, "data:")
	if !isBase64 {
		return "", nil, false
	}
	mediaType, isBase64 = strings.CutSuffix(mediaType, ";base64")
	if !isBase64 {
		return "", nil, false
	}
	if !isSupportedQRCodeMediaType(mediaType) {
		return "", nil, false
	}
	data, err := base64.StdEncoding.DecodeString(payload)
	if err != nil || len(data) == 0 || len(data) > WeChatGroupQRCodeMaxBytes {
		return "", nil, false
	}
	// DetectContentType reads the leading bytes, so a declared type the bytes
	// do not back (an SVG renamed to .png, a truncated file) fails here. SVG
	// never passes: it detects as text/plain, not as image/svg+xml.
	if http.DetectContentType(data) != mediaType {
		return "", nil, false
	}
	return mediaType, data, true
}

// isSupportedQRCodeMediaType limits uploads to raster formats a phone camera
// can scan and that every browser renders inline.
func isSupportedQRCodeMediaType(mediaType string) bool {
	return slices.Contains([]string{"image/png", "image/jpeg", "image/webp", "image/gif"}, mediaType)
}

// ValidateCommunityGroupOption rejects invalid saves so bad URLs or images
// never reach the options table or the public status payload.
func ValidateCommunityGroupOption(key, value string) error {
	plainKey, ok := strings.CutPrefix(key, communityGroupSettingName+".")
	if !ok {
		return nil
	}
	current := GetCommunityGroupSetting()
	switch plainKey {
	case "qq_group_enabled":
		if value != "true" && value != "false" {
			return common.NewMessage("Value must be true or false")
		}
		if value == "true" {
			if strings.TrimSpace(current.QQGroupNumber) == "" || !IsHTTPURL(current.QQGroupShareURL) {
				return common.NewMessage("QQ group number and share URL must be configured before enabling the QQ group entry")
			}
		}
	case "qq_group_number":
		number := strings.TrimSpace(value)
		if strings.ContainsAny(number, "\r\n") {
			return common.NewMessage("QQ group number must be at most 32 characters")
		}
		if utf8.RuneCountInString(number) > QQGroupNumberMaxRunes {
			return common.NewMessage("QQ group number must be at most 32 characters")
		}
	case "qq_group_share_url":
		if value != "" && !IsHTTPURL(value) {
			return common.NewMessage("QQ group share URL must be an absolute http:// or https:// URL")
		}
	case "wechat_group_enabled":
		if value != "true" && value != "false" {
			return common.NewMessage("Value must be true or false")
		}
		if value == "true" {
			if _, _, ok := DecodeWeChatGroupQRCode(current.WeChatGroupQRCode); !ok {
				return common.NewMessage("WeChat group QR code must be uploaded before enabling the WeChat group entry")
			}
		}
	case "wechat_group_qr_code":
		if value != "" {
			if _, _, ok := DecodeWeChatGroupQRCode(value); !ok {
				return common.NewMessage("WeChat group QR code must be a valid image (PNG, JPEG, WebP, or GIF) up to 1 MB")
			}
		}
	default:
		return nil
	}
	return nil
}

// CommunityGroupStatus builds the public /api/status payload. It deliberately
// omits the QR code base64; clients fetch the image from the dedicated
// endpoint so frequent QR rotations never bloat every status response.
func CommunityGroupStatus() map[string]any {
	setting := GetCommunityGroupSetting()
	_, _, configured := DecodeWeChatGroupQRCode(setting.WeChatGroupQRCode)
	qrCodeURL := ""
	if configured {
		qrCodeURL = WeChatGroupQRCodeURLPath
	}
	return map[string]any{
		"qq_group_enabled":                setting.QQGroupEnabled,
		"qq_group_number":                 setting.QQGroupNumber,
		"qq_group_share_url":              setting.QQGroupShareURL,
		"wechat_group_enabled":            setting.WeChatGroupEnabled,
		"wechat_group_qr_code_configured": configured,
		"wechat_group_qr_code_url":        qrCodeURL,
	}
}
