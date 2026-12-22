package controller

import (
	"errors"
	"io"
	"mime"
	"net/http"
	"net/mail"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/system_setting"

	"github.com/gin-gonic/gin"
)

const (
	maxInvoiceFileBytes  = 10 << 20
	maxInvoiceUploadBody = maxInvoiceFileBytes + (1 << 20)
	maxInvoiceRemarkLen  = 500
	maxInvoiceTitleLen   = 200
	maxInvoiceEmailLen   = 254
	maxInvoiceNoLen      = 64
)

type invoiceTitlePayload struct {
	TitleType         string `json:"title_type"`
	Title             string `json:"title"`
	TaxNo             string `json:"tax_no"`
	RegisteredAddress string `json:"registered_address"`
	RegisteredPhone   string `json:"registered_phone"`
	BankName          string `json:"bank_name"`
	BankAccount       string `json:"bank_account"`
	Email             string `json:"email"`
}

type invoiceCreatePayload struct {
	TitleId           int    `json:"title_id"`
	TitleType         string `json:"title_type"`
	InvoiceType       string `json:"invoice_type"`
	Title             string `json:"title"`
	TaxNo             string `json:"tax_no"`
	RegisteredAddress string `json:"registered_address"`
	RegisteredPhone   string `json:"registered_phone"`
	BankName          string `json:"bank_name"`
	BankAccount       string `json:"bank_account"`
	Email             string `json:"email"`
	Remark            string `json:"remark"`
	TopUpIds          []int  `json:"top_up_ids"`
}

type invoiceRejectPayload struct {
	Reason string `json:"reason"`
}

func invalidInvoiceParam(detail string) error {
	return common.NewMessage("Invalid request parameters: {{error}}", map[string]any{"error": detail})
}

func parseInvoiceId(c *gin.Context, notFound error) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiError(c, notFound)
		return 0, false
	}
	return id, true
}

func normalizeInvoiceTitleFields(p payloadFields) (model.InvoiceTitleInput, error) {
	input := model.InvoiceTitleInput{
		TitleType:         strings.TrimSpace(p.titleType),
		Title:             strings.TrimSpace(p.title),
		TaxNo:             strings.TrimSpace(p.taxNo),
		RegisteredAddress: strings.TrimSpace(p.registeredAddress),
		RegisteredPhone:   strings.TrimSpace(p.registeredPhone),
		BankName:          strings.TrimSpace(p.bankName),
		BankAccount:       strings.TrimSpace(p.bankAccount),
		Email:             strings.TrimSpace(p.email),
	}
	if input.TitleType != model.InvoiceTitleTypePersonal && input.TitleType != model.InvoiceTitleTypeCompany {
		return input, common.NewMessage("Invalid invoice title type")
	}
	if input.Title == "" {
		return input, common.NewMessage("Invoice title is required")
	}
	if utf8.RuneCountInString(input.Title) > maxInvoiceTitleLen {
		return input, common.NewMessage("Invoice title is too long")
	}
	if utf8.RuneCountInString(input.TaxNo) > 64 {
		return input, invalidInvoiceParam("tax number is too long")
	}
	if utf8.RuneCountInString(input.RegisteredAddress) > 255 {
		return input, invalidInvoiceParam("registered address is too long")
	}
	if utf8.RuneCountInString(input.RegisteredPhone) > 64 {
		return input, invalidInvoiceParam("registered phone is too long")
	}
	if utf8.RuneCountInString(input.BankName) > 120 {
		return input, invalidInvoiceParam("bank name is too long")
	}
	if utf8.RuneCountInString(input.BankAccount) > 64 {
		return input, invalidInvoiceParam("bank account is too long")
	}
	if input.TitleType == model.InvoiceTitleTypeCompany && input.TaxNo == "" {
		return input, common.NewMessage("Tax number is required for company invoices")
	}
	if input.Email != "" && !isValidInvoiceEmail(input.Email) {
		return input, common.NewMessage("Invoice email is invalid")
	}
	return input, nil
}

// payloadFields 把抬头 JSON 载荷与创建申请载荷的抬头部分归一到同一组字段校验。
type payloadFields struct {
	titleType         string
	title             string
	taxNo             string
	registeredAddress string
	registeredPhone   string
	bankName          string
	bankAccount       string
	email             string
}

func isValidInvoiceEmail(value string) bool {
	if len(value) > maxInvoiceEmailLen {
		return false
	}
	addr, err := mail.ParseAddress(value)
	if err != nil {
		return false
	}
	return addr.Address == value
}

func parseInvoiceTitlePayload(body invoiceTitlePayload) (model.InvoiceTitleInput, error) {
	return normalizeInvoiceTitleFields(payloadFields{
		titleType:         body.TitleType,
		title:             body.Title,
		taxNo:             body.TaxNo,
		registeredAddress: body.RegisteredAddress,
		registeredPhone:   body.RegisteredPhone,
		bankName:          body.BankName,
		bankAccount:       body.BankAccount,
		email:             body.Email,
	})
}

func parseCreateInvoicePayload(body invoiceCreatePayload) (model.InvoiceRequestInput, error) {
	if body.TitleId < 0 {
		return model.InvoiceRequestInput{}, invalidInvoiceParam("title_id")
	}
	titleInput, err := normalizeInvoiceTitleFields(payloadFields{
		titleType:         body.TitleType,
		title:             body.Title,
		taxNo:             body.TaxNo,
		registeredAddress: body.RegisteredAddress,
		registeredPhone:   body.RegisteredPhone,
		bankName:          body.BankName,
		bankAccount:       body.BankAccount,
		email:             body.Email,
	})
	if err != nil {
		return model.InvoiceRequestInput{}, err
	}
	invoiceType := strings.TrimSpace(body.InvoiceType)
	if invoiceType != model.InvoiceTypeNormal && invoiceType != model.InvoiceTypeSpecial {
		return model.InvoiceRequestInput{}, common.NewMessage("Invalid invoice type")
	}
	if invoiceType == model.InvoiceTypeSpecial {
		if titleInput.TitleType != model.InvoiceTitleTypeCompany ||
			titleInput.RegisteredAddress == "" || titleInput.RegisteredPhone == "" ||
			titleInput.BankName == "" || titleInput.BankAccount == "" {
			return model.InvoiceRequestInput{}, common.NewMessage("Special invoice requires company title and complete bank information")
		}
	}
	if titleInput.Email == "" || !isValidInvoiceEmail(titleInput.Email) {
		return model.InvoiceRequestInput{}, common.NewMessage("Invoice email is invalid")
	}
	remark := strings.TrimSpace(body.Remark)
	if utf8.RuneCountInString(remark) > maxInvoiceRemarkLen {
		return model.InvoiceRequestInput{}, invalidInvoiceParam("remark is too long")
	}

	seen := make(map[int]struct{}, len(body.TopUpIds))
	topUpIds := make([]int, 0, len(body.TopUpIds))
	for _, id := range body.TopUpIds {
		if id <= 0 {
			return model.InvoiceRequestInput{}, invalidInvoiceParam("top_up_ids")
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		topUpIds = append(topUpIds, id)
	}
	if len(topUpIds) == 0 {
		return model.InvoiceRequestInput{}, common.NewMessage("Please select at least one top-up order")
	}
	if len(topUpIds) > model.MaxInvoiceTopUpSelection {
		return model.InvoiceRequestInput{}, invalidInvoiceParam("top_up_ids")
	}

	return model.InvoiceRequestInput{
		TitleId:           body.TitleId,
		TitleType:         titleInput.TitleType,
		InvoiceType:       invoiceType,
		Title:             titleInput.Title,
		TaxNo:             titleInput.TaxNo,
		RegisteredAddress: titleInput.RegisteredAddress,
		RegisteredPhone:   titleInput.RegisteredPhone,
		BankName:          titleInput.BankName,
		BankAccount:       titleInput.BankAccount,
		Email:             titleInput.Email,
		Remark:            remark,
		TopUpIds:          topUpIds,
	}, nil
}

func GetUserInvoiceTitles(c *gin.Context) {
	titles, err := model.ListInvoiceTitles(c.GetInt("id"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, titles)
}

func CreateUserInvoiceTitle(c *gin.Context) {
	var body invoiceTitlePayload
	if err := common.DecodeJson(c.Request.Body, &body); err != nil {
		common.ApiError(c, invalidInvoiceParam("invalid JSON body"))
		return
	}
	input, err := parseInvoiceTitlePayload(body)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	title, err := model.CreateInvoiceTitle(c.GetInt("id"), input)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, title)
}

func UpdateUserInvoiceTitle(c *gin.Context) {
	id, ok := parseInvoiceId(c, model.ErrInvoiceTitleNotFound)
	if !ok {
		return
	}
	var body invoiceTitlePayload
	if err := common.DecodeJson(c.Request.Body, &body); err != nil {
		common.ApiError(c, invalidInvoiceParam("invalid JSON body"))
		return
	}
	input, err := parseInvoiceTitlePayload(body)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	title, err := model.UpdateInvoiceTitle(c.GetInt("id"), id, input)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, title)
}

func DeleteUserInvoiceTitle(c *gin.Context) {
	id, ok := parseInvoiceId(c, model.ErrInvoiceTitleNotFound)
	if !ok {
		return
	}
	if err := model.DeleteInvoiceTitle(c.GetInt("id"), id); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

func isValidInvoiceStatus(status string) bool {
	switch status {
	case "", model.InvoiceStatusPending, model.InvoiceStatusIssued, model.InvoiceStatusRejected, model.InvoiceStatusCancelled:
		return true
	}
	return false
}

func GetUserInvoiceRequests(c *gin.Context) {
	status := c.Query("status")
	if !isValidInvoiceStatus(status) {
		common.ApiError(c, invalidInvoiceParam("status"))
		return
	}
	pageInfo := common.GetPageQuery(c)
	requests, total, err := model.GetUserInvoiceRequests(c.GetInt("id"), status, c.Query("keyword"), pageInfo)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(requests)
	common.ApiSuccess(c, pageInfo)
}

func GetEligibleInvoiceTopUps(c *gin.Context) {
	pageInfo := common.GetPageQuery(c)
	topUps, total, err := model.GetInvoiceableTopUps(c.GetInt("id"), c.Query("keyword"), pageInfo)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(topUps)
	common.ApiSuccess(c, pageInfo)
}

func CreateUserInvoiceRequest(c *gin.Context) {
	var body invoiceCreatePayload
	if err := common.DecodeJson(c.Request.Body, &body); err != nil {
		common.ApiError(c, invalidInvoiceParam("invalid JSON body"))
		return
	}
	input, err := parseCreateInvoicePayload(body)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	request, err := model.CreateInvoiceRequest(c.GetInt("id"), input)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	service.NotifyInvoiceRequested(request, c.GetString("username"))
	common.ApiSuccess(c, request)
}

func GetUserInvoiceRequest(c *gin.Context) {
	id, ok := parseInvoiceId(c, model.ErrInvoiceRequestNotFound)
	if !ok {
		return
	}
	request, err := model.GetUserInvoiceRequest(c.GetInt("id"), id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, request)
}

func CancelUserInvoiceRequest(c *gin.Context) {
	id, ok := parseInvoiceId(c, model.ErrInvoiceRequestNotFound)
	if !ok {
		return
	}
	request, err := model.CancelInvoiceRequest(c.GetInt("id"), id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, request)
}

func writeInvoiceFile(c *gin.Context, file *model.InvoiceFile) {
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": file.FileName})
	if disposition == "" {
		disposition = "attachment"
	}
	c.Header("Content-Disposition", disposition)
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Cache-Control", "private, no-store")
	c.Data(http.StatusOK, file.FileMime, file.FileData)
}

func DownloadUserInvoiceFile(c *gin.Context) {
	id, ok := parseInvoiceId(c, model.ErrInvoiceRequestNotFound)
	if !ok {
		return
	}
	if _, err := model.GetUserInvoiceRequest(c.GetInt("id"), id); err != nil {
		common.ApiError(c, err)
		return
	}
	file, err := model.GetInvoiceFile(id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	writeInvoiceFile(c, file)
}

func GetAdminInvoiceRequests(c *gin.Context) {
	status := c.Query("status")
	if !isValidInvoiceStatus(status) {
		common.ApiError(c, invalidInvoiceParam("status"))
		return
	}
	pageInfo := common.GetPageQuery(c)
	requests, total, err := model.GetAdminInvoiceRequests(status, c.Query("keyword"), pageInfo)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(requests)
	common.ApiSuccess(c, pageInfo)
}

func GetAdminInvoiceRequest(c *gin.Context) {
	id, ok := parseInvoiceId(c, model.ErrInvoiceRequestNotFound)
	if !ok {
		return
	}
	request, err := model.GetAdminInvoiceRequest(id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, request)
}

func RejectInvoiceRequest(c *gin.Context) {
	id, ok := parseInvoiceId(c, model.ErrInvoiceRequestNotFound)
	if !ok {
		return
	}
	var body invoiceRejectPayload
	if err := common.DecodeJson(c.Request.Body, &body); err != nil {
		common.ApiError(c, invalidInvoiceParam("invalid JSON body"))
		return
	}
	reason := strings.TrimSpace(body.Reason)
	if reason == "" {
		common.ApiError(c, common.NewMessage("Reject reason is required"))
		return
	}
	if utf8.RuneCountInString(reason) > maxInvoiceRemarkLen {
		common.ApiError(c, invalidInvoiceParam("reason is too long"))
		return
	}
	request, err := model.RejectInvoiceRequest(c.GetInt("id"), id, reason)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, request)
}

func allowedInvoiceMime(mimeType string) bool {
	switch mimeType {
	case "application/pdf", "image/png", "image/jpeg", "image/webp":
		return true
	}
	return false
}

func IssueInvoiceRequest(c *gin.Context) {
	id, ok := parseInvoiceId(c, model.ErrInvoiceRequestNotFound)
	if !ok {
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxInvoiceUploadBody)
	if err := c.Request.ParseMultipartForm(8 << 20); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			common.ApiError(c, common.NewMessage("Invoice file must be a PDF or image up to 10 MB"))
			return
		}
		common.ApiError(c, invalidInvoiceParam("invalid multipart form"))
		return
	}

	invoiceNo := strings.TrimSpace(c.Request.FormValue("invoice_no"))
	if invoiceNo == "" {
		common.ApiError(c, common.NewMessage("Invoice number is required"))
		return
	}
	if utf8.RuneCountInString(invoiceNo) > maxInvoiceNoLen {
		common.ApiError(c, invalidInvoiceParam("invoice number is too long"))
		return
	}
	adminRemark := strings.TrimSpace(c.Request.FormValue("admin_remark"))
	if utf8.RuneCountInString(adminRemark) > maxInvoiceRemarkLen {
		common.ApiError(c, invalidInvoiceParam("remark is too long"))
		return
	}
	var issuedAt int64
	if rawIssuedAt := strings.TrimSpace(c.Request.FormValue("issued_at")); rawIssuedAt != "" {
		parsed, err := strconv.ParseInt(rawIssuedAt, 10, 64)
		if err != nil || parsed <= 0 {
			common.ApiError(c, invalidInvoiceParam("issued_at"))
			return
		}
		issuedAt = parsed
	}

	fileHeader, err := c.FormFile("file")
	if err != nil || fileHeader == nil {
		common.ApiError(c, common.NewMessage("Invoice file is required"))
		return
	}
	file, err := fileHeader.Open()
	if err != nil {
		common.ApiError(c, common.NewMessage("Invoice file must be a PDF or image up to 10 MB"))
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxInvoiceFileBytes+1))
	if err != nil || len(data) == 0 || len(data) > maxInvoiceFileBytes {
		common.ApiError(c, common.NewMessage("Invoice file must be a PDF or image up to 10 MB"))
		return
	}
	detectedMime := http.DetectContentType(data)
	if !allowedInvoiceMime(detectedMime) {
		common.ApiError(c, common.NewMessage("Invoice file must be a PDF or image up to 10 MB"))
		return
	}
	fileName := model.TruncateInvoiceRunes(filepath.Base(fileHeader.Filename), 200)
	if fileName == "" || fileName == "." || fileName == "/" {
		fileName = "invoice"
	}

	request, err := model.IssueInvoiceRequest(c.GetInt("id"), id, invoiceNo, issuedAt, adminRemark, fileName, detectedMime, data)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	emailSent := false
	if err := service.NotifyInvoiceIssued(request.UserId, request); err != nil {
		common.SysError(common.LogText("failed to send invoice issued email for %s: %s", request.RequestNo, err.Error()))
	} else {
		emailSent = true
		notifiedAt := common.GetTimestamp()
		if err := model.MarkInvoiceNotified(request.Id, notifiedAt); err != nil {
			common.SysError(common.LogText("failed to mark invoice notified for %s: %s", request.RequestNo, err.Error()))
		} else {
			request.NotifiedAt = notifiedAt
		}
	}
	common.ApiSuccess(c, gin.H{"request": request, "email_sent": emailSent})
}

func TestInvoiceWebhook(c *gin.Context) {
	webhookURL := strings.TrimSpace(system_setting.GetInvoiceSetting().WeComWebhookURL)
	if webhookURL == "" {
		common.ApiError(c, common.NewMessage("WeCom webhook URL is not configured"))
		return
	}
	if err := service.SendWeComMarkdown(webhookURL, service.BuildInvoiceWebhookTestMarkdown()); err != nil {
		common.SysError(common.LogText("failed to send wecom invoice test message: %s", err.Error()))
		common.ApiError(c, common.NewMessage("WeCom webhook notification failed"))
		return
	}
	common.ApiSuccess(c, gin.H{"sent": true})
}

func DownloadAdminInvoiceFile(c *gin.Context) {
	id, ok := parseInvoiceId(c, model.ErrInvoiceRequestNotFound)
	if !ok {
		return
	}
	if _, err := model.GetAdminInvoiceRequest(id); err != nil {
		common.ApiError(c, err)
		return
	}
	file, err := model.GetInvoiceFile(id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	writeInvoiceFile(c, file)
}
