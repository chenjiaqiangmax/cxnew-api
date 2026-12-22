package model

import (
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

const (
	InvoiceTitleTypePersonal = "personal"
	InvoiceTitleTypeCompany  = "company"

	InvoiceTypeNormal  = "normal"
	InvoiceTypeSpecial = "special"

	InvoiceStatusPending   = "pending"
	InvoiceStatusIssued    = "issued"
	InvoiceStatusRejected  = "rejected"
	InvoiceStatusCancelled = "cancelled"

	MaxInvoiceTitles         = 20
	MaxInvoiceTopUpSelection = 100
)

var (
	ErrInvoiceRequestNotFound = error(common.NewMessage("Invoice request not found"))
	ErrInvoiceTitleNotFound   = error(common.NewMessage("Invoice title not found"))
	ErrInvoiceFileNotFound    = error(common.NewMessage("Invoice file not found"))
	ErrTooManyInvoiceTitles   = error(common.NewMessage("Too many invoice titles"))
	ErrInvoiceNoTopUps        = error(common.NewMessage("Please select at least one top-up order"))
	ErrInvoiceTopUpsInvalid   = error(common.NewMessage("One or more selected top-up orders cannot be invoiced"))
	ErrInvoiceTopUpsOccupied  = error(common.NewMessage("One or more selected top-up orders already have an invoice request"))
	ErrInvoiceOnlyPending     = error(common.NewMessage("Only pending invoice requests can be processed"))
)

// InvoiceTitle 是用户的常用发票抬头（抬头簿）。发票申请单会保存一份抬头快照，
// 因此修改或删除这里的记录不会影响历史申请。
type InvoiceTitle struct {
	Id                int    `json:"id" gorm:"primaryKey"`
	UserId            int    `json:"user_id" gorm:"not null;index:idx_invoice_titles_user_id"`
	TitleType         string `json:"title_type" gorm:"type:varchar(16);not null"`
	Title             string `json:"title" gorm:"type:varchar(200);not null"`
	TaxNo             string `json:"tax_no" gorm:"type:varchar(64);not null"`
	RegisteredAddress string `json:"registered_address" gorm:"type:varchar(255);not null"`
	RegisteredPhone   string `json:"registered_phone" gorm:"type:varchar(64);not null"`
	BankName          string `json:"bank_name" gorm:"type:varchar(120);not null"`
	BankAccount       string `json:"bank_account" gorm:"type:varchar(64);not null"`
	Email             string `json:"email" gorm:"type:varchar(255);not null"`
	CreatedAt         int64  `json:"created_at" gorm:"bigint;not null"`
	UpdatedAt         int64  `json:"updated_at" gorm:"bigint;not null"`
}

func (*InvoiceTitle) TableName() string { return "invoice_titles" }

// InvoiceRequest 是一张开票申请单，保存抬头快照，金额仅由后端按所选 top_ups 汇总。
type InvoiceRequest struct {
	Id                int            `json:"id" gorm:"primaryKey"`
	RequestNo         string         `json:"request_no" gorm:"type:varchar(40);not null;uniqueIndex"`
	UserId            int            `json:"user_id" gorm:"not null;index:idx_invoice_requests_user_created,priority:1"`
	TitleId           int            `json:"title_id,omitempty" gorm:"index"`
	TitleType         string         `json:"title_type" gorm:"type:varchar(16);not null"`
	InvoiceType       string         `json:"invoice_type" gorm:"type:varchar(16);not null"`
	Title             string         `json:"title" gorm:"type:varchar(200);not null"`
	TaxNo             string         `json:"tax_no" gorm:"type:varchar(64);not null"`
	RegisteredAddress string         `json:"registered_address,omitempty" gorm:"type:varchar(255);not null"`
	RegisteredPhone   string         `json:"registered_phone,omitempty" gorm:"type:varchar(64);not null"`
	BankName          string         `json:"bank_name,omitempty" gorm:"type:varchar(120);not null"`
	BankAccount       string         `json:"bank_account,omitempty" gorm:"type:varchar(64);not null"`
	Email             string         `json:"email" gorm:"type:varchar(255);not null"`
	Remark            string         `json:"remark,omitempty" gorm:"type:varchar(500);not null"`
	Amount            float64        `json:"amount" gorm:"type:decimal(12,2);not null"`
	Status            string         `json:"status" gorm:"type:varchar(16);not null;index:idx_invoice_requests_status_created,priority:1"`
	InvoiceNo         string         `json:"invoice_no,omitempty" gorm:"type:varchar(64);not null"`
	IssuedAt          int64          `json:"issued_at,omitempty" gorm:"bigint;not null"`
	AdminRemark       string         `json:"admin_remark,omitempty" gorm:"type:varchar(500);not null"`
	RejectReason      string         `json:"reject_reason,omitempty" gorm:"type:varchar(500);not null"`
	HandledBy         int            `json:"handled_by,omitempty" gorm:"not null"`
	HandledAt         int64          `json:"handled_at,omitempty" gorm:"bigint;not null"`
	NotifiedAt        int64          `json:"notified_at,omitempty" gorm:"bigint;not null"`
	CreatedAt         int64          `json:"created_at" gorm:"bigint;not null;index:idx_invoice_requests_user_created,priority:2;index:idx_invoice_requests_status_created,priority:2"`
	UpdatedAt         int64          `json:"updated_at" gorm:"bigint;not null"`
	HasFile           bool           `json:"has_file" gorm:"-"`
	Username          string         `json:"username,omitempty" gorm:"-"`
	Items             []*InvoiceItem `json:"items,omitempty" gorm:"-"`
}

func (*InvoiceRequest) TableName() string { return "invoice_requests" }

// InvoiceItem 关联申请单与充值订单。ActiveTopUpId 仅在申请有效（pending/issued）时
// 指向 TopUpId，撤销或驳回后置 NULL 释放订单；唯一索引保证一笔订单同时只被一份有效申请占用。
type InvoiceItem struct {
	Id            int     `json:"id" gorm:"primaryKey"`
	InvoiceId     int     `json:"invoice_id" gorm:"not null;index:idx_invoice_items_invoice_id"`
	UserId        int     `json:"user_id" gorm:"not null;index"`
	TopUpId       int     `json:"top_up_id" gorm:"not null;index"`
	ActiveTopUpId *int    `json:"-" gorm:"uniqueIndex:idx_invoice_items_active_topup"`
	TradeNo       string  `json:"trade_no" gorm:"type:varchar(255);not null"`
	Amount        float64 `json:"amount" gorm:"type:decimal(12,2);not null"`
	CreatedAt     int64   `json:"created_at" gorm:"bigint;not null"`
}

func (*InvoiceItem) TableName() string { return "invoice_items" }

// InvoiceFile 保存已开票申请的发票文件，独立表避免列表查询读取 BLOB。
type InvoiceFile struct {
	InvoiceId int    `json:"-" gorm:"primaryKey"`
	FileName  string `json:"file_name" gorm:"type:varchar(255);not null"`
	FileMime  string `json:"file_mime" gorm:"type:varchar(100);not null"`
	FileSize  int64  `json:"file_size" gorm:"bigint;not null"`
	FileData  []byte `json:"-" gorm:"not null"`
	CreatedAt int64  `json:"created_at" gorm:"bigint;not null"`
}

func (*InvoiceFile) TableName() string { return "invoice_files" }

// InvoiceTitleInput 是创建或编辑发票抬头时已校验、去空白后的字段集合。
type InvoiceTitleInput struct {
	TitleType         string
	Title             string
	TaxNo             string
	RegisteredAddress string
	RegisteredPhone   string
	BankName          string
	BankAccount       string
	Email             string
}

// InvoiceRequestInput 是创建发票申请的输入。金额不在其中，只能由所选订单汇总得出。
type InvoiceRequestInput struct {
	TitleId           int
	TitleType         string
	InvoiceType       string
	Title             string
	TaxNo             string
	RegisteredAddress string
	RegisteredPhone   string
	BankName          string
	BankAccount       string
	Email             string
	Remark            string
	TopUpIds          []int
}

func ListInvoiceTitles(userId int) ([]*InvoiceTitle, error) {
	titles := make([]*InvoiceTitle, 0)
	err := DB.Where("user_id = ?", userId).Order("id desc").Find(&titles).Error
	if err != nil {
		return nil, err
	}
	return titles, nil
}

func CreateInvoiceTitle(userId int, input InvoiceTitleInput) (*InvoiceTitle, error) {
	now := common.GetTimestamp()
	title := &InvoiceTitle{
		UserId:            userId,
		TitleType:         input.TitleType,
		Title:             input.Title,
		TaxNo:             input.TaxNo,
		RegisteredAddress: input.RegisteredAddress,
		RegisteredPhone:   input.RegisteredPhone,
		BankName:          input.BankName,
		BankAccount:       input.BankAccount,
		Email:             input.Email,
		CreatedAt:         now,
		UpdatedAt:         now,
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		var count int64
		if err := tx.Model(&InvoiceTitle{}).Where("user_id = ?", userId).Count(&count).Error; err != nil {
			return err
		}
		if count >= MaxInvoiceTitles {
			return ErrTooManyInvoiceTitles
		}
		return tx.Create(title).Error
	})
	if err != nil {
		return nil, err
	}
	return title, nil
}

func UpdateInvoiceTitle(userId, id int, input InvoiceTitleInput) (*InvoiceTitle, error) {
	title := &InvoiceTitle{}
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("id = ? AND user_id = ?", id, userId).First(title).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvoiceTitleNotFound
			}
			return err
		}
		title.TitleType = input.TitleType
		title.Title = input.Title
		title.TaxNo = input.TaxNo
		title.RegisteredAddress = input.RegisteredAddress
		title.RegisteredPhone = input.RegisteredPhone
		title.BankName = input.BankName
		title.BankAccount = input.BankAccount
		title.Email = input.Email
		title.UpdatedAt = common.GetTimestamp()
		return tx.Save(title).Error
	})
	if err != nil {
		return nil, err
	}
	return title, nil
}

func DeleteInvoiceTitle(userId, id int) error {
	result := DB.Where("id = ? AND user_id = ?", id, userId).Delete(&InvoiceTitle{})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return ErrInvoiceTitleNotFound
	}
	return nil
}

func escapeInvoiceLike(value string) string {
	value = strings.ReplaceAll(value, "!", "!!")
	value = strings.ReplaceAll(value, "%", "!%")
	value = strings.ReplaceAll(value, "_", "!_")
	return value
}

func GenerateInvoiceRequestNo() string {
	return "INV" + time.Now().Format("20060102150405") + strings.ToUpper(common.GetRandomString(6))
}

func isDuplicateKeyError(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		return true
	}
	text := err.Error()
	return strings.Contains(text, "UNIQUE constraint failed") ||
		strings.Contains(text, "Duplicate entry") ||
		strings.Contains(text, "duplicate key value")
}

func roundMoney(value float64) float64 {
	return decimal.NewFromFloat(value).Round(2).InexactFloat64()
}

// CreateInvoiceRequest 在事务内校验订单归属与占用（行锁 + active_top_up_id 唯一索引），
// 汇总金额并写入申请单与订单明细。返回的申请单已附带 Items。
func CreateInvoiceRequest(userId int, input InvoiceRequestInput) (*InvoiceRequest, error) {
	if len(input.TopUpIds) == 0 {
		return nil, ErrInvoiceNoTopUps
	}
	now := common.GetTimestamp()
	request := &InvoiceRequest{
		RequestNo:         GenerateInvoiceRequestNo(),
		UserId:            userId,
		TitleId:           input.TitleId,
		TitleType:         input.TitleType,
		InvoiceType:       input.InvoiceType,
		Title:             input.Title,
		TaxNo:             input.TaxNo,
		RegisteredAddress: input.RegisteredAddress,
		RegisteredPhone:   input.RegisteredPhone,
		BankName:          input.BankName,
		BankAccount:       input.BankAccount,
		Email:             input.Email,
		Remark:            input.Remark,
		Status:            InvoiceStatusPending,
		CreatedAt:         now,
		UpdatedAt:         now,
	}
	items := make([]*InvoiceItem, 0, len(input.TopUpIds))
	err := DB.Transaction(func(tx *gorm.DB) error {
		if input.TitleId > 0 {
			var title InvoiceTitle
			if err := tx.Where("id = ? AND user_id = ?", input.TitleId, userId).First(&title).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return ErrInvoiceTitleNotFound
				}
				return err
			}
		}

		var topUps []*TopUp
		if err := lockForUpdate(tx).Where("id IN ?", input.TopUpIds).Order("id asc").Find(&topUps).Error; err != nil {
			return err
		}
		if len(topUps) != len(input.TopUpIds) {
			return ErrInvoiceTopUpsInvalid
		}
		total := decimal.Zero
		for _, topUp := range topUps {
			if topUp.UserId != userId || topUp.Status != common.TopUpStatusSuccess || topUp.Money <= 0 {
				return ErrInvoiceTopUpsInvalid
			}
			total = total.Add(decimal.NewFromFloat(topUp.Money))
		}

		var occupied int64
		if err := tx.Model(&InvoiceItem{}).Where("active_top_up_id IN ?", input.TopUpIds).Count(&occupied).Error; err != nil {
			return err
		}
		if occupied > 0 {
			return ErrInvoiceTopUpsOccupied
		}

		request.Amount = total.Round(2).InexactFloat64()
		if err := tx.Create(request).Error; err != nil {
			return err
		}
		for _, topUp := range topUps {
			topUpId := topUp.Id
			item := &InvoiceItem{
				InvoiceId:     request.Id,
				UserId:        userId,
				TopUpId:       topUpId,
				ActiveTopUpId: &topUpId,
				TradeNo:       topUp.TradeNo,
				Amount:        roundMoney(topUp.Money),
				CreatedAt:     now,
			}
			if err := tx.Create(item).Error; err != nil {
				if isDuplicateKeyError(err) {
					return ErrInvoiceTopUpsOccupied
				}
				return err
			}
			items = append(items, item)
		}
		return nil
	})
	if err != nil {
		if isDuplicateKeyError(err) {
			return nil, ErrInvoiceTopUpsOccupied
		}
		return nil, err
	}
	request.Items = items
	return request, nil
}

// GetInvoiceableTopUps 返回用户可开票的充值订单：本人已完成、金额大于 0 且未被有效申请占用。
// 不受充值记录列表 30 天窗口限制。
func GetInvoiceableTopUps(userId int, keyword string, pageInfo *common.PageInfo) ([]*TopUp, int64, error) {
	query := DB.Model(&TopUp{}).
		Where("user_id = ? AND status = ? AND money > 0", userId, common.TopUpStatusSuccess).
		Where("NOT EXISTS (SELECT 1 FROM invoice_items WHERE invoice_items.active_top_up_id = top_ups.id)")
	if keyword = strings.TrimSpace(keyword); keyword != "" {
		query = query.Where("trade_no LIKE ? ESCAPE '!'", "%"+escapeInvoiceLike(keyword)+"%")
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	topUps := make([]*TopUp, 0)
	if err := query.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&topUps).Error; err != nil {
		return nil, 0, err
	}
	return topUps, total, nil
}

func attachInvoiceFileFlags(requests []*InvoiceRequest) error {
	if len(requests) == 0 {
		return nil
	}
	ids := make([]int, 0, len(requests))
	for _, request := range requests {
		ids = append(ids, request.Id)
	}
	var fileIds []int
	if err := DB.Model(&InvoiceFile{}).Where("invoice_id IN ?", ids).Pluck("invoice_id", &fileIds).Error; err != nil {
		return err
	}
	withFile := make(map[int]struct{}, len(fileIds))
	for _, id := range fileIds {
		withFile[id] = struct{}{}
	}
	for _, request := range requests {
		_, request.HasFile = withFile[request.Id]
	}
	return nil
}

func attachInvoiceUsernames(requests []*InvoiceRequest) error {
	if len(requests) == 0 {
		return nil
	}
	ids := make([]int, 0, len(requests))
	seen := make(map[int]struct{}, len(requests))
	for _, request := range requests {
		if _, ok := seen[request.UserId]; ok {
			continue
		}
		seen[request.UserId] = struct{}{}
		ids = append(ids, request.UserId)
	}
	type userSummary struct {
		Id       int
		Username string
	}
	var users []userSummary
	if err := DB.Model(&User{}).Select("id, username").Where("id IN ?", ids).Find(&users).Error; err != nil {
		return err
	}
	names := make(map[int]string, len(users))
	for _, user := range users {
		names[user.Id] = user.Username
	}
	for _, request := range requests {
		request.Username = names[request.UserId]
	}
	return nil
}

func applyInvoiceKeywordFilter(query *gorm.DB, keyword string) *gorm.DB {
	keyword = strings.TrimSpace(keyword)
	if keyword == "" {
		return query
	}
	pattern := "%" + escapeInvoiceLike(keyword) + "%"
	return query.Where("(request_no LIKE ? ESCAPE '!' OR title LIKE ? ESCAPE '!')", pattern, pattern)
}

func loadInvoiceRequestDetail(request *InvoiceRequest) error {
	items := make([]*InvoiceItem, 0)
	if err := DB.Where("invoice_id = ?", request.Id).Order("id asc").Find(&items).Error; err != nil {
		return err
	}
	request.Items = items
	var count int64
	if err := DB.Model(&InvoiceFile{}).Where("invoice_id = ?", request.Id).Count(&count).Error; err != nil {
		return err
	}
	request.HasFile = count > 0
	return nil
}

func GetUserInvoiceRequests(userId int, status, keyword string, pageInfo *common.PageInfo) ([]*InvoiceRequest, int64, error) {
	query := DB.Model(&InvoiceRequest{}).Where("user_id = ?", userId)
	if status != "" {
		query = query.Where("status = ?", status)
	}
	query = applyInvoiceKeywordFilter(query, keyword)
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	requests := make([]*InvoiceRequest, 0)
	if err := query.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&requests).Error; err != nil {
		return nil, 0, err
	}
	if err := attachInvoiceFileFlags(requests); err != nil {
		return nil, 0, err
	}
	return requests, total, nil
}

func GetUserInvoiceRequest(userId, id int) (*InvoiceRequest, error) {
	request := &InvoiceRequest{}
	err := DB.Where("id = ? AND user_id = ?", id, userId).First(request).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrInvoiceRequestNotFound
		}
		return nil, err
	}
	if err := loadInvoiceRequestDetail(request); err != nil {
		return nil, err
	}
	return request, nil
}

func GetAdminInvoiceRequests(status, keyword string, pageInfo *common.PageInfo) ([]*InvoiceRequest, int64, error) {
	query := DB.Model(&InvoiceRequest{})
	if status != "" {
		query = query.Where("status = ?", status)
	}
	query = applyInvoiceKeywordFilter(query, keyword)
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	requests := make([]*InvoiceRequest, 0)
	if err := query.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&requests).Error; err != nil {
		return nil, 0, err
	}
	if err := attachInvoiceFileFlags(requests); err != nil {
		return nil, 0, err
	}
	if err := attachInvoiceUsernames(requests); err != nil {
		return nil, 0, err
	}
	return requests, total, nil
}

func GetAdminInvoiceRequest(id int) (*InvoiceRequest, error) {
	request := &InvoiceRequest{}
	err := DB.Where("id = ?", id).First(request).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrInvoiceRequestNotFound
		}
		return nil, err
	}
	if err := loadInvoiceRequestDetail(request); err != nil {
		return nil, err
	}
	if err := attachInvoiceUsernames([]*InvoiceRequest{request}); err != nil {
		return nil, err
	}
	return request, nil
}

func releaseInvoiceItems(tx *gorm.DB, invoiceId int) error {
	return tx.Model(&InvoiceItem{}).Where("invoice_id = ?", invoiceId).Updates(map[string]any{"active_top_up_id": nil}).Error
}

// CancelInvoiceRequest 仅允许撤销 pending 的本人申请，并释放所选订单。
func CancelInvoiceRequest(userId, id int) (*InvoiceRequest, error) {
	now := common.GetTimestamp()
	request := &InvoiceRequest{}
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("id = ? AND user_id = ?", id, userId).First(request).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvoiceRequestNotFound
			}
			return err
		}
		if request.Status != InvoiceStatusPending {
			return ErrInvoiceOnlyPending
		}
		result := tx.Model(&InvoiceRequest{}).
			Where("id = ? AND user_id = ? AND status = ?", id, userId, InvoiceStatusPending).
			Updates(map[string]any{"status": InvoiceStatusCancelled, "updated_at": now})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrInvoiceOnlyPending
		}
		if err := releaseInvoiceItems(tx, id); err != nil {
			return err
		}
		request.Status = InvoiceStatusCancelled
		request.UpdatedAt = now
		return nil
	})
	if err != nil {
		return nil, err
	}
	return request, nil
}

func lockInvoiceRequestForHandle(tx *gorm.DB, id int) (*InvoiceRequest, error) {
	request := &InvoiceRequest{}
	if err := lockForUpdate(tx).First(request, id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrInvoiceRequestNotFound
		}
		return nil, err
	}
	if request.Status != InvoiceStatusPending {
		return nil, ErrInvoiceOnlyPending
	}
	return request, nil
}

// RejectInvoiceRequest 驳回待处理的申请并释放所选订单。
func RejectInvoiceRequest(adminId, id int, reason string) (*InvoiceRequest, error) {
	now := common.GetTimestamp()
	request := &InvoiceRequest{}
	err := DB.Transaction(func(tx *gorm.DB) error {
		locked, err := lockInvoiceRequestForHandle(tx, id)
		if err != nil {
			return err
		}
		request = locked
		result := tx.Model(&InvoiceRequest{}).
			Where("id = ? AND status = ?", id, InvoiceStatusPending).
			Updates(map[string]any{
				"status":        InvoiceStatusRejected,
				"reject_reason": reason,
				"handled_by":    adminId,
				"handled_at":    now,
				"updated_at":    now,
			})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrInvoiceOnlyPending
		}
		if err := releaseInvoiceItems(tx, id); err != nil {
			return err
		}
		request.Status = InvoiceStatusRejected
		request.RejectReason = reason
		request.HandledBy = adminId
		request.HandledAt = now
		request.UpdatedAt = now
		return nil
	})
	if err != nil {
		return nil, err
	}
	return request, nil
}

// IssueInvoiceRequest 将待处理的申请更新为已开票并写入发票文件。
func IssueInvoiceRequest(adminId, id int, invoiceNo string, issuedAt int64, adminRemark string, fileName, fileMime string, fileData []byte) (*InvoiceRequest, error) {
	now := common.GetTimestamp()
	if issuedAt <= 0 {
		issuedAt = now
	}
	request := &InvoiceRequest{}
	err := DB.Transaction(func(tx *gorm.DB) error {
		locked, err := lockInvoiceRequestForHandle(tx, id)
		if err != nil {
			return err
		}
		request = locked
		result := tx.Model(&InvoiceRequest{}).
			Where("id = ? AND status = ?", id, InvoiceStatusPending).
			Updates(map[string]any{
				"status":       InvoiceStatusIssued,
				"invoice_no":   invoiceNo,
				"issued_at":    issuedAt,
				"admin_remark": adminRemark,
				"handled_by":   adminId,
				"handled_at":   now,
				"updated_at":   now,
			})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrInvoiceOnlyPending
		}
		file := &InvoiceFile{
			InvoiceId: id,
			FileName:  fileName,
			FileMime:  fileMime,
			FileSize:  int64(len(fileData)),
			FileData:  fileData,
			CreatedAt: now,
		}
		if err := tx.Create(file).Error; err != nil {
			return err
		}
		request.Status = InvoiceStatusIssued
		request.InvoiceNo = invoiceNo
		request.IssuedAt = issuedAt
		request.AdminRemark = adminRemark
		request.HandledBy = adminId
		request.HandledAt = now
		request.UpdatedAt = now
		request.HasFile = true
		return nil
	})
	if err != nil {
		return nil, err
	}
	return request, nil
}

func GetInvoiceFile(invoiceId int) (*InvoiceFile, error) {
	file := &InvoiceFile{}
	if err := DB.Where("invoice_id = ?", invoiceId).First(file).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrInvoiceFileNotFound
		}
		return nil, err
	}
	return file, nil
}

func MarkInvoiceNotified(id int, ts int64) error {
	return DB.Model(&InvoiceRequest{}).Where("id = ?", id).Update("notified_at", ts).Error
}

// TruncateInvoiceRunes 按字符数截断并去空白，供 controller 等调用方做字段长度归一化。
func TruncateInvoiceRunes(value string, maxRunes int) string {
	value = strings.TrimSpace(value)
	if utf8.RuneCountInString(value) <= maxRunes {
		return value
	}
	runes := []rune(value)
	return string(runes[:maxRunes])
}
