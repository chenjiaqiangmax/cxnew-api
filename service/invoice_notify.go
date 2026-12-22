package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/system_setting"
)

const (
	weComTimeout          = 5 * time.Second
	weComMarkdownMaxBytes = 4096
	weComResponseMaxBytes = 64 * 1024
)

// collapseWeComText 去掉换行与控制字符并折叠空白，同时把可能被企业微信 markdown
// 解析成链接或标题的字符替换为全角形式，避免用户输入拼出伪造行或链接。
func collapseWeComText(value string) string {
	value = strings.TrimSpace(value)
	replacer := strings.NewReplacer(
		"\r", " ", "\n", " ", "\t", " ",
		"[", "【", "]", "】", "(", "（", ")", "）",
		"<", "＜", ">", "＞", "*", "＊", "_", "＿",
		"`", "｀", "~", "～", "#", "＃",
	)
	value = replacer.Replace(value)
	return strings.Join(strings.Fields(value), " ")
}

func truncateUTF8Bytes(value string, maxBytes int) string {
	if len(value) <= maxBytes {
		return value
	}
	var builder strings.Builder
	used := 0
	for _, r := range value {
		size := utf8.RuneLen(r)
		if used+size > maxBytes-3 {
			break
		}
		builder.WriteRune(r)
		used += size
	}
	return builder.String() + "..."
}

func invoiceTypeLabel(invoiceType string) string {
	if invoiceType == model.InvoiceTypeSpecial {
		return "增值税专用发票"
	}
	return "增值税普通发票"
}

func invoiceTitleTypeLabel(titleType string) string {
	if titleType == model.InvoiceTitleTypeCompany {
		return "企业"
	}
	return "个人"
}

// BuildInvoiceRequestedWeComMarkdown 生成用户提交开票申请后推送给会计的企业微信群
// markdown 消息，内容包含申请编号、用户、抬头、类型、金额、邮箱、提交时间与处理提示。
func BuildInvoiceRequestedWeComMarkdown(req *model.InvoiceRequest, username string) string {
	var builder strings.Builder
	builder.WriteString("**新开票申请待处理**\n\n")
	builder.WriteString("> 申请编号：" + collapseWeComText(req.RequestNo) + "\n")
	builder.WriteString("> 用户：" + collapseWeComText(username) + "\n")
	builder.WriteString("> 发票抬头：" + collapseWeComText(req.Title) + "（" +
		invoiceTitleTypeLabel(req.TitleType) + "・" + invoiceTypeLabel(req.InvoiceType) + "）\n")
	builder.WriteString(fmt.Sprintf("> 金额：¥%.2f\n", req.Amount))
	builder.WriteString("> 接收邮箱：" + collapseWeComText(req.Email) + "\n")
	builder.WriteString("> 提交时间：" + time.Unix(req.CreatedAt, 0).Format("2006-01-02 15:04:05") + "\n")
	if remark := collapseWeComText(req.Remark); remark != "" {
		builder.WriteString("> 备注：" + remark + "\n")
	}
	builder.WriteString("\n请前往「" + collapseWeComText(common.SystemName) + "」后台「发票管理」处理。")
	return truncateUTF8Bytes(builder.String(), weComMarkdownMaxBytes)
}

// BuildInvoiceWebhookTestMarkdown 生成「发送测试」按钮推送的企业微信群 markdown 消息。
func BuildInvoiceWebhookTestMarkdown() string {
	return "**发票通知测试消息**\n\n" +
		"> 企业微信 webhook 配置成功，之后的客户开票申请会推送到这里。\n" +
		"> 系统：" + collapseWeComText(common.SystemName) + "\n" +
		"> 时间：" + time.Now().Format("2006-01-02 15:04:05")
}

// SendWeComMarkdown 按企业微信群机器人协议 POST 一条 markdown 消息。HTTP 非 2xx
// 或响应 errcode 非 0 都返回错误；错误信息不包含 webhook 地址，避免日志泄露 key。
func SendWeComMarkdown(webhookURL, content string) error {
	if err := ValidateSSRFProtectedFetchURL(webhookURL); err != nil {
		return errors.New("wecom webhook URL is not allowed")
	}
	payload, err := common.Marshal(map[string]any{
		"msgtype":  "markdown",
		"markdown": map[string]string{"content": content},
	})
	if err != nil {
		return fmt.Errorf("failed to marshal wecom payload: %w", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), weComTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, webhookURL, bytes.NewReader(payload))
	if err != nil {
		return errors.New("failed to build wecom webhook request")
	}
	req.Header.Set("Content-Type", "application/json")
	client := GetSSRFProtectedHTTPClient()
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		if urlErr, ok := errors.AsType[*url.Error](err); ok {
			err = urlErr.Err
		}
		return fmt.Errorf("wecom webhook request failed: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, weComResponseMaxBytes))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("wecom webhook returned HTTP %d", resp.StatusCode)
	}
	var result struct {
		ErrCode int    `json:"errcode"`
		ErrMsg  string `json:"errmsg"`
	}
	if err := common.Unmarshal(body, &result); err != nil {
		return errors.New("wecom webhook returned an invalid response")
	}
	if result.ErrCode != 0 {
		return fmt.Errorf("wecom webhook error %d: %s", result.ErrCode, result.ErrMsg)
	}
	return nil
}

// NotifyInvoiceRequested 在用户提交开票申请后异步推送企业微信通知。未配置地址时跳过；
// 推送失败只记日志，不阻塞申请接口，也不做重试落库。
func NotifyInvoiceRequested(req *model.InvoiceRequest, username string) {
	clone := *req
	go func() {
		defer func() {
			if r := recover(); r != nil {
				common.SysError(common.LogText("wecom invoice notification panic: %v", r))
			}
		}()
		webhookURL := strings.TrimSpace(system_setting.GetInvoiceSetting().WeComWebhookURL)
		if webhookURL == "" {
			return
		}
		content := BuildInvoiceRequestedWeComMarkdown(&clone, username)
		if err := SendWeComMarkdown(webhookURL, content); err != nil {
			common.SysError(common.LogText("failed to send wecom invoice notification for %s: %s", clone.RequestNo, err.Error()))
		}
	}()
}

// NotifyInvoiceIssued 向申请单填写的邮箱发送开票完成通知邮件，正文中的用户输入
// 全部经过 HTML 转义。返回错误由调用方记录并决定是否回写 notified_at。
func NotifyInvoiceIssued(userId int, req *model.InvoiceRequest) error {
	if req.Email == "" {
		return nil
	}
	lang := model.GetUserLanguage(userId)
	if lang == "" {
		lang = common.DefaultLanguage
	}
	base := strings.TrimRight(system_setting.ServerAddress, "/")
	link := base + "/invoices"
	issuedDate := time.Unix(req.IssuedAt, 0).Format("2006-01-02")
	subject := i18n.Translate(lang, i18n.MsgInvoiceIssuedSubject, map[string]any{
		"SystemName": html.EscapeString(common.SystemName),
	})
	intro := i18n.Translate(lang, i18n.MsgInvoiceIssuedIntro, map[string]any{
		"RequestNo": html.EscapeString(req.RequestNo),
	})
	detail := i18n.Translate(lang, i18n.MsgInvoiceIssuedDetail, map[string]any{
		"Title":      html.EscapeString(req.Title),
		"InvoiceNo":  html.EscapeString(req.InvoiceNo),
		"IssuedDate": html.EscapeString(issuedDate),
		"Amount":     html.EscapeString(fmt.Sprintf("¥%.2f", req.Amount)),
	})
	linkText := i18n.Translate(lang, i18n.MsgInvoiceIssuedLink, map[string]any{
		"Link": html.EscapeString(link),
	})
	content := fmt.Sprintf("<p>%s</p><p>%s</p><p>%s</p>", intro, detail, linkText)
	file, err := model.GetInvoiceFile(req.Id)
	if err != nil {
		return fmt.Errorf("failed to load invoice file: %w", err)
	}
	return common.SendEmailWithAttachments(subject, req.Email, content, []common.EmailAttachment{{
		FileName:    file.FileName,
		ContentType: file.FileMime,
		Data:        file.FileData,
	}})
}
