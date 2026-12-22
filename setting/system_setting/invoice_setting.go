package system_setting

import (
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	invoiceSettingName = "invoice_setting"

	WeComWebhookURLMaxRunes = 1024
)

// InvoiceSetting 保存与客户发票相关的可配置项。WeComWebhookURL 为企业微信群机器人
// 地址，用户提交开票申请时推送 markdown 通知；留空则不推送。
type InvoiceSetting struct {
	WeComWebhookURL string `json:"wecom_webhook_url"`
}

var invoiceSetting = InvoiceSetting{}

func init() {
	config.GlobalConfig.Register(invoiceSettingName, &invoiceSetting)
}

func GetInvoiceSetting() *InvoiceSetting {
	return &invoiceSetting
}

// ValidateWeComWebhookURL 校验企业微信 webhook 地址：非空时必须是带 host 的
// http(s) 绝对地址，不允许携带用户信息或控制字符，长度不超过 1024 字符。
func ValidateWeComWebhookURL(value string) error {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil
	}
	if utf8.RuneCountInString(trimmed) > WeComWebhookURLMaxRunes {
		return common.NewMessage("WeCom webhook URL must be an absolute http:// or https:// URL")
	}
	for _, r := range trimmed {
		if r < 0x20 || r == 0x7f {
			return common.NewMessage("WeCom webhook URL must be an absolute http:// or https:// URL")
		}
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" || parsed.User != nil {
		return common.NewMessage("WeCom webhook URL must be an absolute http:// or https:// URL")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return common.NewMessage("WeCom webhook URL must be an absolute http:// or https:// URL")
	}
	return nil
}

// ValidateInvoiceSettingOption 是 model/option.go validateOptionValue 的接入点。
func ValidateInvoiceSettingOption(key, value string) error {
	plainKey, ok := strings.CutPrefix(key, invoiceSettingName+".")
	if !ok {
		return nil
	}
	if plainKey == "wecom_webhook_url" {
		return ValidateWeComWebhookURL(value)
	}
	return nil
}
