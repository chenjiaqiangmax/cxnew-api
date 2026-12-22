package controller

import (
	"bufio"
	"bytes"
	"encoding/base64"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"net/textproto"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupInvoiceTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	require.NoError(t, i18n.Init())
	previousDB, previousLogDB := model.DB, model.LOG_DB
	previousRedisEnabled := common.RedisEnabled
	previousMainDatabaseType, previousLogDatabaseType := common.MainDatabaseType(), common.LogDatabaseType()
	dialect := os.Getenv("TEST_INVOICE_DIALECT")
	if dialect == "" {
		dialect = os.Getenv("TEST_MANAGE_USER_DIALECT")
	}
	if dialect == "" {
		dialect = "sqlite"
	}
	databaseTypes := map[string]common.DatabaseType{
		"sqlite": common.DatabaseTypeSQLite, "mysql": common.DatabaseTypeMySQL, "postgres": common.DatabaseTypePostgreSQL,
	}
	require.Contains(t, databaseTypes, dialect)
	dsn := os.Getenv("TEST_" + strings.ToUpper(dialect) + "_DSN")
	db, _ := newAuditTestDatabase(t, dialect, dsn)
	model.DB, model.LOG_DB = db, db
	common.RedisEnabled = false
	common.SetDatabaseTypes(databaseTypes[dialect], databaseTypes[dialect])
	t.Cleanup(func() {
		model.DB, model.LOG_DB = previousDB, previousLogDB
		common.RedisEnabled = previousRedisEnabled
		common.SetDatabaseTypes(previousMainDatabaseType, previousLogDatabaseType)
		sqlDB, err := db.DB()
		if err == nil {
			_ = sqlDB.Close()
		}
	})
	require.NoError(t, db.AutoMigrate(
		&model.User{},
		&model.TopUp{},
		&model.InvoiceTitle{},
		&model.InvoiceRequest{},
		&model.InvoiceItem{},
		&model.InvoiceFile{},
	))
	if dialect == "sqlite" {
		sqlDB, err := db.DB()
		require.NoError(t, err)
		sqlDB.SetMaxOpenConns(1)
	}
	for _, user := range []struct {
		id       int
		username string
		role     int
	}{
		{301, "alice301", common.RoleCommonUser},
		{401, "alice401", common.RoleCommonUser},
		{501, "alice501", common.RoleCommonUser},
		{601, "alice601", common.RoleCommonUser},
		{900, "root", common.RoleRootUser},
	} {
		require.NoError(t, db.Create(&model.User{Id: user.id, Username: user.username, Role: user.role, Status: common.UserStatusEnabled, AffCode: fmt.Sprintf("aff%d", user.id)}).Error)
	}
	return db
}

func performInvoiceRequest(t *testing.T, method, path, body string, userId int, role int, username string, handler gin.HandlerFunc) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(method, path, strings.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Params = gin.Params{{Key: "id", Value: pathParamID(path)}}
	if userId > 0 {
		c.Set("id", userId)
		c.Set("username", username)
		c.Set("role", role)
	}
	handler(c)
	return recorder
}

func pathParamID(path string) string {
	trimmed := strings.Trim(path, "/")
	parts := strings.Split(trimmed, "/")
	for i := len(parts) - 1; i >= 0; i-- {
		part := parts[i]
		if part == "cancel" || part == "file" {
			continue
		}
		if part == "invoice_titles" || part == "invoices" || part == "requests" {
			break
		}
		if isNumeric(part) {
			return part
		}
	}
	return ""
}

func isNumeric(value string) bool {
	if value == "" {
		return false
	}
	for _, r := range value {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func decodeInvoiceResponse(t *testing.T, recorder *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var payload map[string]any
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &payload))
	return payload
}

func invoiceResponseData(t *testing.T, recorder *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	payload := decodeInvoiceResponse(t, recorder)
	require.Equal(t, true, payload["success"], "response: %s", recorder.Body.String())
	data, ok := payload["data"].(map[string]any)
	require.True(t, ok, "response data: %s", recorder.Body.String())
	return data
}

func createInvoiceTestTopUp(t *testing.T, db *gorm.DB, userId int, tradeNo string, money float64, status string) *model.TopUp {
	t.Helper()
	topUp := &model.TopUp{
		UserId:        userId,
		Amount:        100,
		Money:         money,
		TradeNo:       tradeNo,
		PaymentMethod: "alipay",
		CreateTime:    common.GetTimestamp(),
		CompleteTime:  common.GetTimestamp(),
		Status:        status,
	}
	require.NoError(t, db.Create(topUp).Error)
	return topUp
}

func companyTitlePayload(title, taxNo, email string) string {
	return fmt.Sprintf(`{"title_type":"company","title":%q,"tax_no":%q,"registered_address":"北京市海淀区","registered_phone":"010-12345678","bank_name":"招商银行","bank_account":"6225880000000000","email":%q}`, title, taxNo, email)
}

func createInvoiceTestRequest(t *testing.T, userId int, username string, titleId int, topUpIds []int, title string, invoiceType string) *httptest.ResponseRecorder {
	t.Helper()
	ids := strings.Trim(strings.Join(strings.Fields(fmt.Sprint(topUpIds)), ","), "[]")
	payload := fmt.Sprintf(`{"title_id":%d,"title_type":"company","invoice_type":%q,"title":%q,"tax_no":"91110000MA01ABCD12","registered_address":"北京市海淀区","registered_phone":"010-12345678","bank_name":"招商银行","bank_account":"6225880000000000","email":"finance@example.com","remark":"月结","top_up_ids":[%s]}`,
		titleId, invoiceType, title, ids)
	return performInvoiceRequest(t, http.MethodPost, "/api/user/invoices", payload, userId, common.RoleCommonUser, username, CreateUserInvoiceRequest)
}

func TestInvoiceTitleCRUDAndOwnership(t *testing.T) {
	db := setupInvoiceTestDB(t)
	userA, userB := 101, 102
	rec := performInvoiceRequest(t, http.MethodPost, "/api/user/invoice_titles", companyTitlePayload("甲公司", "91110000MA01ABCD12", "a@example.com"), userA, common.RoleCommonUser, "alice", CreateUserInvoiceTitle)
	titleA := invoiceResponseData(t, rec)
	idA := int(titleA["id"].(float64))
	require.Equal(t, "甲公司", titleA["title"])

	rec = performInvoiceRequest(t, http.MethodPost, "/api/user/invoice_titles", companyTitlePayload("乙公司", "91110000MA01EFGH34", ""), userA, common.RoleCommonUser, "alice", CreateUserInvoiceTitle)
	idB := int(invoiceResponseData(t, rec)["id"].(float64))

	rec = performInvoiceRequest(t, http.MethodPut, fmt.Sprintf("/api/user/invoice_titles/%d", idA), companyTitlePayload("甲公司（改）", "91110000MA01ABCD12", "b@example.com"), userA, common.RoleCommonUser, "alice", UpdateUserInvoiceTitle)
	updated := invoiceResponseData(t, rec)
	require.Equal(t, "甲公司（改）", updated["title"])
	require.Equal(t, "b@example.com", updated["email"])

	// 其他用户不能修改或删除
	rec = performInvoiceRequest(t, http.MethodPut, fmt.Sprintf("/api/user/invoice_titles/%d", idA), companyTitlePayload("恶意修改", "91110000MA01ABCD12", ""), userB, common.RoleCommonUser, "bob", UpdateUserInvoiceTitle)
	require.Equal(t, false, decodeInvoiceResponse(t, rec)["success"])
	require.Equal(t, "Invoice title not found", decodeInvoiceResponse(t, rec)["message_key"])

	rec = performInvoiceRequest(t, http.MethodDelete, fmt.Sprintf("/api/user/invoice_titles/%d", idA), "", userB, common.RoleCommonUser, "bob", DeleteUserInvoiceTitle)
	require.Equal(t, false, decodeInvoiceResponse(t, rec)["success"])

	rec = performInvoiceRequest(t, http.MethodDelete, fmt.Sprintf("/api/user/invoice_titles/%d", idB), "", userA, common.RoleCommonUser, "alice", DeleteUserInvoiceTitle)
	require.Equal(t, true, decodeInvoiceResponse(t, rec)["success"])

	// 越权删除后原抬头仍在
	var count int64
	require.NoError(t, db.Model(&model.InvoiceTitle{}).Where("id = ?", idA).Count(&count).Error)
	require.Equal(t, int64(1), count)

	// 抬头列表只返回本人数据
	rec = performInvoiceRequest(t, http.MethodGet, "/api/user/invoice_titles", "", userA, common.RoleCommonUser, "alice", GetUserInvoiceTitles)
	var listResp struct {
		Success bool                 `json:"success"`
		Data    []model.InvoiceTitle `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &listResp))
	require.Len(t, listResp.Data, 1)

	// 上限 20 条
	for i := 0; i < model.MaxInvoiceTitles-1; i++ {
		rec = performInvoiceRequest(t, http.MethodPost, "/api/user/invoice_titles", companyTitlePayload(fmt.Sprintf("公司%d", i), "91110000MA01ABCD12", ""), userA, common.RoleCommonUser, "alice", CreateUserInvoiceTitle)
		require.Equal(t, true, decodeInvoiceResponse(t, rec)["success"], rec.Body.String())
	}
	rec = performInvoiceRequest(t, http.MethodPost, "/api/user/invoice_titles", companyTitlePayload("第21个", "91110000MA01ABCD12", ""), userA, common.RoleCommonUser, "alice", CreateUserInvoiceTitle)
	require.Equal(t, false, decodeInvoiceResponse(t, rec)["success"])
	require.Equal(t, "Too many invoice titles", decodeInvoiceResponse(t, rec)["message_key"])

	// 非法入参
	for _, tc := range []struct {
		name string
		body string
		key  string
	}{
		{"company without tax no", `{"title_type":"company","title":"某公司"}`, "Tax number is required for company invoices"},
		{"bad title type", `{"title_type":"other","title":"某公司"}`, "Invalid invoice title type"},
		{"empty title", `{"title_type":"personal","title":"   "}`, "Invoice title is required"},
		{"bad email", `{"title_type":"personal","title":"张三","email":"not-an-email"}`, "Invoice email is invalid"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec = performInvoiceRequest(t, http.MethodPost, "/api/user/invoice_titles", tc.body, userB, common.RoleCommonUser, "bob", CreateUserInvoiceTitle)
			require.Equal(t, tc.key, decodeInvoiceResponse(t, rec)["message_key"])
		})
	}
}

func TestInvoiceCreateAndEligibleTopUps(t *testing.T) {
	db := setupInvoiceTestDB(t)
	userA, userB := 201, 202
	topUp1 := createInvoiceTestTopUp(t, db, userA, "T-U1", 10.50, common.TopUpStatusSuccess)
	topUp2 := createInvoiceTestTopUp(t, db, userA, "T-U2", 20.25, common.TopUpStatusSuccess)
	_ = createInvoiceTestTopUp(t, db, userA, "T-PENDING", 99, common.TopUpStatusPending)
	_ = createInvoiceTestTopUp(t, db, userA, "T-ZERO", 0, common.TopUpStatusSuccess)
	otherTopUp := createInvoiceTestTopUp(t, db, userB, "T-OTHER", 50, common.TopUpStatusSuccess)

	// 可开票列表仅返回本人成功且 money>0 的订单
	gin.SetMode(gin.TestMode)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/user/invoices/eligible_topups?p=1&page_size=20", nil)
	c.Set("id", userA)
	GetEligibleInvoiceTopUps(c)
	var eligible struct {
		Data struct {
			Items []model.TopUp `json:"items"`
			Total int           `json:"total"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &eligible))
	require.Equal(t, 2, eligible.Data.Total)

	// 创建申请（带抬头 id，金额只由订单决定；客户端额外传 amount 也不生效）
	rec = performInvoiceRequest(t, http.MethodPost, "/api/user/invoice_titles", companyTitlePayload("北京测试公司", "91110000MA01ABCD12", "c@example.com"), userA, common.RoleCommonUser, "alice", CreateUserInvoiceTitle)
	titleId := int(invoiceResponseData(t, rec)["id"].(float64))

	payload := fmt.Sprintf(`{"title_id":%d,"title_type":"company","invoice_type":"normal","title":"北京测试公司","tax_no":"91110000MA01ABCD12","email":"finance@example.com","amount":999999,"top_up_ids":[%d,%d]}`, titleId, topUp1.Id, topUp2.Id)
	rec = performInvoiceRequest(t, http.MethodPost, "/api/user/invoices", payload, userA, common.RoleCommonUser, "alice", CreateUserInvoiceRequest)
	created := invoiceResponseData(t, rec)
	require.Equal(t, "pending", created["status"])
	require.Equal(t, 30.75, created["amount"])
	requestId := int(created["id"].(float64))
	require.Equal(t, titleId, int(created["title_id"].(float64)))

	// 订单被占用：可开票列表为空，重复申请报已申请
	rec = httptest.NewRecorder()
	c, _ = gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/user/invoices/eligible_topups", nil)
	c.Set("id", userA)
	GetEligibleInvoiceTopUps(c)
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &eligible))
	require.Equal(t, 0, eligible.Data.Total)

	rec = performInvoiceRequest(t, http.MethodPost, "/api/user/invoices", fmt.Sprintf(`{"title_type":"company","invoice_type":"normal","title":"北京测试公司","tax_no":"91110000MA01ABCD12","email":"finance@example.com","top_up_ids":[%d]}`, topUp1.Id), userA, common.RoleCommonUser, "alice", CreateUserInvoiceRequest)
	require.Equal(t, "One or more selected top-up orders already have an invoice request", decodeInvoiceResponse(t, rec)["message_key"])

	// 不能选他人订单
	rec = performInvoiceRequest(t, http.MethodPost, "/api/user/invoices", fmt.Sprintf(`{"title_type":"company","invoice_type":"normal","title":"北京测试公司","tax_no":"91110000MA01ABCD12","email":"finance@example.com","top_up_ids":[%d]}`, otherTopUp.Id), userA, common.RoleCommonUser, "alice", CreateUserInvoiceRequest)
	require.Equal(t, "One or more selected top-up orders cannot be invoiced", decodeInvoiceResponse(t, rec)["message_key"])

	// 他人不能查看我的申请
	rec = performInvoiceRequest(t, http.MethodGet, fmt.Sprintf("/api/user/invoices/%d", requestId), "", userB, common.RoleCommonUser, "bob", GetUserInvoiceRequest)
	require.Equal(t, "Invoice request not found", decodeInvoiceResponse(t, rec)["message_key"])

	// 用户列表与详情
	rec = performInvoiceRequest(t, http.MethodGet, "/api/user/invoices?status=pending", "", userA, common.RoleCommonUser, "alice", GetUserInvoiceRequests)
	var page struct {
		Data struct {
			Items []model.InvoiceRequest `json:"items"`
			Total int                    `json:"total"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &page))
	require.Equal(t, 1, page.Data.Total)
	require.False(t, page.Data.Items[0].HasFile)

	rec = performInvoiceRequest(t, http.MethodGet, fmt.Sprintf("/api/user/invoices/%d", requestId), "", userA, common.RoleCommonUser, "alice", GetUserInvoiceRequest)
	detail := invoiceResponseData(t, rec)
	items, ok := detail["items"].([]any)
	require.True(t, ok)
	require.Len(t, items, 2)

	// 非法入参
	for _, tc := range []struct {
		name string
		body string
		key  string
	}{
		{"no top ups", `{"title_type":"personal","invoice_type":"normal","title":"张三","email":"a@example.com","top_up_ids":[]}`, "Please select at least one top-up order"},
		{"special without bank info", fmt.Sprintf(`{"title_type":"company","invoice_type":"special","title":"某公司","tax_no":"91110000MA01ABCD12","email":"a@example.com","top_up_ids":[%d]}`, topUp1.Id), "Special invoice requires company title and complete bank information"},
		{"bad email", fmt.Sprintf(`{"title_type":"personal","invoice_type":"normal","title":"张三","email":"bad","top_up_ids":[%d]}`, topUp1.Id), "Invoice email is invalid"},
		{"other title id", fmt.Sprintf(`{"title_id":99999,"title_type":"personal","invoice_type":"normal","title":"张三","email":"a@example.com","top_up_ids":[%d]}`, topUp1.Id), "Invoice title not found"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := performInvoiceRequest(t, http.MethodPost, "/api/user/invoices", tc.body, userA, common.RoleCommonUser, "alice", CreateUserInvoiceRequest)
			require.Equal(t, tc.key, decodeInvoiceResponse(t, rec)["message_key"])
		})
	}
}

func TestInvoiceCancelRejectAndRelease(t *testing.T) {
	db := setupInvoiceTestDB(t)
	userA, admin := 301, 900
	topUp := createInvoiceTestTopUp(t, db, userA, "T-C1", 12.34, common.TopUpStatusSuccess)

	rec := createInvoiceTestRequest(t, userA, "alice", 0, []int{topUp.Id}, "个人抬头", "normal")
	created := invoiceResponseData(t, rec)
	requestId := int(created["id"].(float64))

	// 撤销后状态 cancelled，订单释放可重新申请
	rec = performInvoiceRequest(t, http.MethodPost, fmt.Sprintf("/api/user/invoices/%d/cancel", requestId), "", userA, common.RoleCommonUser, "alice", CancelUserInvoiceRequest)
	require.Equal(t, "cancelled", invoiceResponseData(t, rec)["status"])
	rec = performInvoiceRequest(t, http.MethodPost, fmt.Sprintf("/api/user/invoices/%d/cancel", requestId), "", userA, common.RoleCommonUser, "alice", CancelUserInvoiceRequest)
	require.Equal(t, "Only pending invoice requests can be processed", decodeInvoiceResponse(t, rec)["message_key"])

	// 释放后可再次申请
	rec = createInvoiceTestRequest(t, userA, "alice", 0, []int{topUp.Id}, "个人抬头", "normal")
	created2 := invoiceResponseData(t, rec)
	requestId2 := int(created2["id"].(float64))

	// 驳回必须填原因；驳回后释放订单
	rec = performInvoiceRequest(t, http.MethodPost, fmt.Sprintf("/api/invoice/requests/%d/reject", requestId2), `{"reason":"  "}`, admin, common.RoleAdminUser, "root", RejectInvoiceRequest)
	require.Equal(t, "Reject reason is required", decodeInvoiceResponse(t, rec)["message_key"])

	rec = performInvoiceRequest(t, http.MethodPost, fmt.Sprintf("/api/invoice/requests/%d/reject", requestId2), `{"reason":"抬头信息有误"}`, admin, common.RoleAdminUser, "root", RejectInvoiceRequest)
	rejected := invoiceResponseData(t, rec)
	require.Equal(t, "rejected", rejected["status"])
	require.Equal(t, "抬头信息有误", rejected["reject_reason"])

	// 终态不可再驳回或撤销
	rec = performInvoiceRequest(t, http.MethodPost, fmt.Sprintf("/api/invoice/requests/%d/reject", requestId2), `{"reason":"再次驳回"}`, admin, common.RoleAdminUser, "root", RejectInvoiceRequest)
	require.Equal(t, "Only pending invoice requests can be processed", decodeInvoiceResponse(t, rec)["message_key"])
	rec = performInvoiceRequest(t, http.MethodPost, fmt.Sprintf("/api/user/invoices/%d/cancel", requestId2), "", userA, common.RoleCommonUser, "alice", CancelUserInvoiceRequest)
	require.Equal(t, "Only pending invoice requests can be processed", decodeInvoiceResponse(t, rec)["message_key"])

	// 驳回后订单回到可开票列表
	rec = createInvoiceTestRequest(t, userA, "alice", 0, []int{topUp.Id}, "个人抬头", "normal")
	require.Equal(t, true, decodeInvoiceResponse(t, rec)["success"], rec.Body.String())

	// 管理端列表与详情含用户名
	gin.SetMode(gin.TestMode)
	rec = httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/invoice/requests?keyword=个人抬头", nil)
	c.Set("id", admin)
	GetAdminInvoiceRequests(c)
	var list struct {
		Data struct {
			Items []model.InvoiceRequest `json:"items"`
			Total int                    `json:"total"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &list))
	require.Equal(t, 3, list.Data.Total)
	require.Equal(t, "alice301", list.Data.Items[0].Username)

	rec = performInvoiceRequest(t, http.MethodGet, fmt.Sprintf("/api/invoice/requests/%d", requestId2), "", admin, common.RoleAdminUser, "root", GetAdminInvoiceRequest)
	adminDetail := invoiceResponseData(t, rec)
	require.Equal(t, "rejected", adminDetail["status"])
	require.Equal(t, "alice301", adminDetail["username"])
}

func buildInvoiceIssueMultipart(t *testing.T, invoiceNo string, issuedAt int64, adminRemark string, fileName string, fileData []byte) (*bytes.Buffer, string) {
	t.Helper()
	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)
	require.NoError(t, writer.WriteField("invoice_no", invoiceNo))
	if issuedAt > 0 {
		require.NoError(t, writer.WriteField("issued_at", fmt.Sprintf("%d", issuedAt)))
	}
	require.NoError(t, writer.WriteField("admin_remark", adminRemark))
	header := make(textproto.MIMEHeader)
	header.Set("Content-Disposition", fmt.Sprintf(`form-data; name="file"; filename="%s"`, fileName))
	header.Set("Content-Type", "application/octet-stream")
	part, err := writer.CreatePart(header)
	require.NoError(t, err)
	_, err = part.Write(fileData)
	require.NoError(t, err)
	require.NoError(t, writer.Close())
	return &buf, writer.FormDataContentType()
}

func performInvoiceIssue(t *testing.T, requestId int, adminId int, invoiceNo string, issuedAt int64, remark string, fileName string, fileData []byte) *httptest.ResponseRecorder {
	t.Helper()
	body, contentType := buildInvoiceIssueMultipart(t, invoiceNo, issuedAt, remark, fileName, fileData)
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, fmt.Sprintf("/api/invoice/requests/%d/issue", requestId), body)
	c.Request.Header.Set("Content-Type", contentType)
	c.Params = gin.Params{{Key: "id", Value: fmt.Sprintf("%d", requestId)}}
	c.Set("id", adminId)
	c.Set("username", "root")
	c.Set("role", common.RoleAdminUser)
	IssueInvoiceRequest(c)
	return recorder
}

func startFakeSMTP(t *testing.T) (host string, port int, received chan string) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	t.Cleanup(func() { _ = listener.Close() })
	messages := make(chan string, 4)
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				reader := textproto.NewReader(bufio.NewReader(conn))
				writer := bufio.NewWriter(conn)
				writeLine := func(line string) {
					_, _ = writer.WriteString(line + "\r\n")
					_ = writer.Flush()
				}
				writeLine("220 localhost ESMTP fake")
				for {
					line, err := reader.ReadLine()
					if err != nil {
						return
					}
					upper := strings.ToUpper(line)
					switch {
					case strings.HasPrefix(upper, "EHLO"), strings.HasPrefix(upper, "HELO"):
						writeLine("250 localhost")
					case strings.HasPrefix(upper, "DATA"):
						writeLine("354 End data with <CR><LF>.<CR><LF>")
						var data strings.Builder
						for {
							dataLine, err := reader.ReadLine()
							if err != nil {
								return
							}
							if dataLine == "." {
								break
							}
							data.WriteString(dataLine)
							data.WriteString("\n")
						}
						messages <- data.String()
						writeLine("250 OK")
					case strings.HasPrefix(upper, "QUIT"):
						writeLine("221 Bye")
						return
					default:
						writeLine("250 OK")
					}
				}
			}(conn)
		}
	}()
	addr := listener.Addr().(*net.TCPAddr)
	return "127.0.0.1", addr.Port, messages
}

// extractInvoiceEmailAttachment 解析假 SMTP 收到的邮件报文，取出唯一的附件
// 文件名与 base64 解码后的原始字节。
func extractInvoiceEmailAttachment(t *testing.T, message string) (string, []byte) {
	t.Helper()
	parsed, err := mail.ReadMessage(strings.NewReader(message))
	require.NoError(t, err)
	mediaType, params, err := mime.ParseMediaType(parsed.Header.Get("Content-Type"))
	require.NoError(t, err)
	require.Equal(t, "multipart/mixed", mediaType)
	reader := multipart.NewReader(parsed.Body, params["boundary"])
	for {
		part, err := reader.NextPart()
		if err == io.EOF {
			break
		}
		require.NoError(t, err)
		dispositionHeader := part.Header.Get("Content-Disposition")
		if dispositionHeader == "" {
			continue
		}
		disposition, dispositionParams, err := mime.ParseMediaType(dispositionHeader)
		require.NoError(t, err)
		if disposition != "attachment" {
			continue
		}
		encoded, err := io.ReadAll(part)
		require.NoError(t, err)
		cleaned := strings.NewReplacer("\r", "", "\n", "").Replace(string(encoded))
		decoded, err := base64.StdEncoding.DecodeString(cleaned)
		require.NoError(t, err)
		return dispositionParams["filename"], decoded
	}
	t.Fatal("expected the invoice email to carry an attachment")
	return "", nil
}

func TestInvoiceIssueFileAndEmail(t *testing.T) {
	db := setupInvoiceTestDB(t)
	userA, userB, admin := 401, 402, 900
	topUp := createInvoiceTestTopUp(t, db, userA, "T-I1", 88.80, common.TopUpStatusSuccess)
	rec := createInvoiceTestRequest(t, userA, "alice", 0, []int{topUp.Id}, "开票测试公司", "normal")
	requestId := int(invoiceResponseData(t, rec)["id"].(float64))

	// 准备本地假 SMTP
	smtpHost, smtpPort, emails := startFakeSMTP(t)
	previousServer, previousPort, previousFrom := common.SMTPServer, common.SMTPPort, common.SMTPFrom
	previousSSL, previousStartTLS := common.SMTPSSLEnabled, common.SMTPStartTLSEnabled
	previousAccount, previousToken := common.SMTPAccount, common.SMTPToken
	previousOptionMap := common.OptionMap
	common.SMTPServer, common.SMTPPort, common.SMTPFrom = smtpHost, smtpPort, "noreply@example.com"
	common.SMTPSSLEnabled, common.SMTPStartTLSEnabled = false, false
	common.SMTPAccount, common.SMTPToken = "", ""
	common.OptionMap = map[string]string{"EmailProvider": "smtp"}
	system_setting.ServerAddress = "https://newapi.example.com"
	t.Cleanup(func() {
		common.SMTPServer, common.SMTPPort, common.SMTPFrom = previousServer, previousPort, previousFrom
		common.SMTPSSLEnabled, common.SMTPStartTLSEnabled = previousSSL, previousStartTLS
		common.SMTPAccount, common.SMTPToken = previousAccount, previousToken
		common.OptionMap = previousOptionMap
	})

	// 非法文件：非 PDF/图片
	rec = performInvoiceIssue(t, requestId, admin, "FP20260001", 1766390400, "备注", "fake.txt", []byte("hello world, not a pdf"))
	require.Equal(t, "Invoice file must be a PDF or image up to 10 MB", decodeInvoiceResponse(t, rec)["message_key"])
	// 缺少文件
	rec = performInvoiceIssue(t, requestId, admin, "", 0, "", "empty.pdf", []byte("%PDF-1.4\n"))
	require.Equal(t, "Invoice number is required", decodeInvoiceResponse(t, rec)["message_key"])

	// 正常开票（小 PDF）
	pdfData := []byte("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n")
	rec = performInvoiceIssue(t, requestId, admin, "FP20260001", 1766390400, "已开具", "发票.pdf", pdfData)
	payload := decodeInvoiceResponse(t, rec)
	require.Equal(t, true, payload["success"], rec.Body.String())
	data := payload["data"].(map[string]any)
	require.Equal(t, true, data["email_sent"])
	requestData := data["request"].(map[string]any)
	require.Equal(t, "issued", requestData["status"])
	require.Equal(t, "FP20260001", requestData["invoice_no"])
	require.NotZero(t, requestData["notified_at"])

	select {
	case message := <-emails:
		require.Contains(t, message, "FP20260001")
		require.Contains(t, message, "https://newapi.example.com/invoices")
		require.Contains(t, message, "finance@example.com")
		// 开票邮件必须带发票文件附件（multipart/mixed 中的 attachment 部分）
		attachmentName, attachmentData := extractInvoiceEmailAttachment(t, message)
		require.Equal(t, "发票.pdf", attachmentName)
		require.Equal(t, pdfData, attachmentData)
	case <-time.After(3 * time.Second):
		t.Fatal("expected invoice issued email to be sent")
	}

	// 再次操作已开票申请报错
	rec = performInvoiceIssue(t, requestId, admin, "FP20260002", 0, "", "发票.pdf", pdfData)
	require.Equal(t, "Only pending invoice requests can be processed", decodeInvoiceResponse(t, rec)["message_key"])

	// 本人下载文件
	gin.SetMode(gin.TestMode)
	rec = httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/user/invoices/%d/file", requestId), nil)
	c.Params = gin.Params{{Key: "id", Value: fmt.Sprintf("%d", requestId)}}
	c.Set("id", userA)
	DownloadUserInvoiceFile(c)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, "application/pdf", rec.Header().Get("Content-Type"))
	require.Contains(t, rec.Header().Get("Content-Disposition"), "attachment")
	require.Equal(t, "nosniff", rec.Header().Get("X-Content-Type-Options"))
	require.Equal(t, "private, no-store", rec.Header().Get("Cache-Control"))
	require.Equal(t, pdfData, rec.Body.Bytes())

	// 其他用户不能查看详情或下载文件
	rec = performInvoiceRequest(t, http.MethodGet, fmt.Sprintf("/api/user/invoices/%d", requestId), "", userB, common.RoleCommonUser, "bob", GetUserInvoiceRequest)
	require.Equal(t, "Invoice request not found", decodeInvoiceResponse(t, rec)["message_key"])
	rec = httptest.NewRecorder()
	c, _ = gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/user/invoices/%d/file", requestId), nil)
	c.Params = gin.Params{{Key: "id", Value: fmt.Sprintf("%d", requestId)}}
	c.Set("id", userB)
	DownloadUserInvoiceFile(c)
	require.Equal(t, "Invoice request not found", decodeInvoiceResponse(t, rec)["message_key"])

	// 管理员下载文件
	rec = httptest.NewRecorder()
	c, _ = gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/invoice/requests/%d/file", requestId), nil)
	c.Params = gin.Params{{Key: "id", Value: fmt.Sprintf("%d", requestId)}}
	c.Set("id", admin)
	DownloadAdminInvoiceFile(c)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, pdfData, rec.Body.Bytes())

	// 已开票申请用户详情带 has_file 与 notified_at
	rec = performInvoiceRequest(t, http.MethodGet, fmt.Sprintf("/api/user/invoices/%d", requestId), "", userA, common.RoleCommonUser, "alice", GetUserInvoiceRequest)
	detail := invoiceResponseData(t, rec)
	require.Equal(t, true, detail["has_file"])
	require.NotZero(t, detail["notified_at"])
}

func TestInvoiceWeComNotification(t *testing.T) {
	require.NoError(t, i18n.Init())
	// 保存的是 markdown 内容，测试直接验证纯函数输出
	req := &model.InvoiceRequest{
		RequestNo:   "INV20261222120000ABCDEF",
		Title:       "测试[公司]\n伪造行",
		TitleType:   model.InvoiceTitleTypeCompany,
		InvoiceType: model.InvoiceTypeSpecial,
		Amount:      123.45,
		Email:       "finance@example.com",
		Remark:      "备注_含下划线",
		CreatedAt:   1766390400,
	}
	content := service.BuildInvoiceRequestedWeComMarkdown(req, "alice")
	require.Contains(t, content, "INV20261222120000ABCDEF")
	require.Contains(t, content, "alice")
	require.Contains(t, content, "测试【公司】 伪造行")
	require.Contains(t, content, "¥123.45")
	require.Contains(t, content, "finance@example.com")
	require.Contains(t, content, "发票管理")
	require.NotContains(t, strings.Split(content, "\n")[3], "伪造行\n")

	// webhook 测试与非法配置校验
	for _, tc := range []struct {
		value string
		ok    bool
	}{
		{"", true},
		{"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc", true},
		{"http://example.com/hook", true},
		{"ftp://example.com/hook", false},
		{"qyapi.weixin.qq.com/cgi-bin/webhook/send", false},
		{"https://user:pass@example.com/hook", false},
		{"https://example.com/hook\nx", false},
	} {
		err := system_setting.ValidateWeComWebhookURL(tc.value)
		if tc.ok {
			assert.NoError(t, err, tc.value)
		} else {
			assert.Error(t, err, tc.value)
		}
	}
}

func TestInvoiceWeComEndpointAndHandler(t *testing.T) {
	setupInvoiceTestDB(t)
	previousSetting := *system_setting.GetInvoiceSetting()
	previousFetch := *system_setting.GetFetchSetting()
	t.Cleanup(func() {
		*system_setting.GetInvoiceSetting() = previousSetting
		*system_setting.GetFetchSetting() = previousFetch
	})
	fetch := system_setting.GetFetchSetting()
	fetch.EnableSSRFProtection = false

	var mu sync.Mutex
	var payloads []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = common.DecodeJson(r.Body, &body)
		mu.Lock()
		payloads = append(payloads, body)
		mu.Unlock()
		_, _ = w.Write([]byte(`{"errcode":0,"errmsg":"ok"}`))
	}))
	defer server.Close()

	system_setting.GetInvoiceSetting().WeComWebhookURL = server.URL + "/hook"
	// 测试按钮
	rec := performInvoiceRequest(t, http.MethodPost, "/api/invoice/webhook/test", "", 900, common.RoleAdminUser, "root", TestInvoiceWebhook)
	require.Equal(t, true, decodeInvoiceResponse(t, rec)["success"], rec.Body.String())

	// 未配置时返回明确错误
	system_setting.GetInvoiceSetting().WeComWebhookURL = ""
	rec = performInvoiceRequest(t, http.MethodPost, "/api/invoice/webhook/test", "", 900, common.RoleAdminUser, "root", TestInvoiceWebhook)
	require.Equal(t, "WeCom webhook URL is not configured", decodeInvoiceResponse(t, rec)["message_key"])

	// 配置后提交申请触发异步推送
	system_setting.GetInvoiceSetting().WeComWebhookURL = server.URL + "/hook"
	db := model.DB
	topUp := createInvoiceTestTopUp(t, db, 501, "T-W1", 66.00, common.TopUpStatusSuccess)
	rec = createInvoiceTestRequest(t, 501, "alice", 0, []int{topUp.Id}, "推送测试公司", "normal")
	require.Equal(t, true, decodeInvoiceResponse(t, rec)["success"], rec.Body.String())

	deadline := time.Now().Add(3 * time.Second)
	for {
		mu.Lock()
		count := len(payloads)
		mu.Unlock()
		if count >= 2 || time.Now().After(deadline) {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	mu.Lock()
	defer mu.Unlock()
	require.GreaterOrEqual(t, len(payloads), 2)
	testPayload := payloads[0]
	require.Equal(t, "markdown", testPayload["msgtype"])
	notifyPayload := payloads[1]
	require.Equal(t, "markdown", notifyPayload["msgtype"])
	markdown := notifyPayload["markdown"].(map[string]any)
	require.Contains(t, markdown["content"], "推送测试公司")
	require.Contains(t, markdown["content"], "¥66.00")
}

func TestInvoiceConcurrentTopUpOccupation(t *testing.T) {
	db := setupInvoiceTestDB(t)
	topUp := createInvoiceTestTopUp(t, db, 601, "T-CON", 10, common.TopUpStatusSuccess)

	var wg sync.WaitGroup
	successCount := 0
	var mu sync.Mutex
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rec := createInvoiceTestRequest(t, 601, "alice", 0, []int{topUp.Id}, "并发测试", "normal")
			if decodeInvoiceResponse(t, rec)["success"] == true {
				mu.Lock()
				successCount++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	require.Equal(t, 1, successCount)
	var active int64
	require.NoError(t, db.Model(&model.InvoiceItem{}).Where("active_top_up_id = ?", topUp.Id).Count(&active).Error)
	require.Equal(t, int64(1), active)
}
