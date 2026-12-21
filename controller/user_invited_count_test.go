package controller

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func registerUserWithAffCode(t *testing.T, username, affCode string) *httptest.ResponseRecorder {
	t.Helper()
	body, err := common.Marshal(map[string]string{
		"username": username,
		"password": "password123",
		"aff_code": affCode,
	})
	require.NoError(t, err)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/api/user/register", strings.NewReader(string(body)))
	c.Request.Header.Set("Content-Type", "application/json")
	Register(c)
	return recorder
}

func TestInvitedCountUsesInviteRelationWhenInviterRewardIsZero(t *testing.T) {
	db := setupManageUserTestDB(t)
	payment := operation_setting.GetPaymentSetting()
	oldConfirmed, oldVersion := payment.ComplianceConfirmed, payment.ComplianceTermsVersion
	oldInviterQuota := common.QuotaForInviter
	oldRegister, oldPasswordRegister, oldEmailVerification := common.RegisterEnabled, common.PasswordRegisterEnabled, common.EmailVerificationEnabled
	t.Cleanup(func() {
		payment.ComplianceConfirmed, payment.ComplianceTermsVersion = oldConfirmed, oldVersion
		common.QuotaForInviter = oldInviterQuota
		common.RegisterEnabled, common.PasswordRegisterEnabled, common.EmailVerificationEnabled = oldRegister, oldPasswordRegister, oldEmailVerification
	})
	common.RegisterEnabled = true
	common.PasswordRegisterEnabled = true
	common.EmailVerificationEnabled = false
	common.QuotaForInviter = 0
	// 保持支付合规未确认：即使奖励分支完全不执行，邀请人数也要按 inviter_id 实时统计。
	payment.ComplianceConfirmed = false
	payment.ComplianceTermsVersion = ""

	inviter := model.User{
		Username: "inviter-controller",
		Password: "password123",
		Status:   common.UserStatusEnabled,
		Group:    "default",
		AffCode:  "ctrl-aff",
	}
	require.NoError(t, db.Create(&inviter).Error)

	recorder := registerUserWithAffCode(t, "invitee-controller", "ctrl-aff")
	require.Contains(t, recorder.Body.String(), `"success":true`)

	var invitee model.User
	require.NoError(t, db.Where("username = ?", "invitee-controller").First(&invitee).Error)
	assert.Equal(t, inviter.Id, invitee.InviterId, "registration must still persist inviter_id")

	var storedInviter model.User
	require.NoError(t, db.First(&storedInviter, inviter.Id).Error)
	assert.Equal(t, 0, storedInviter.AffCount, "aff_count accumulator is not incremented when reward is off")

	// /api/user/self 的 aff_count 必须是实时统计值 1，而不是旧的累加列 0。
	response := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(response)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/user/self", nil)
	c.Set("id", inviter.Id)
	c.Set("role", inviter.Role)
	GetSelf(c)
	var selfResult struct {
		Success bool           `json:"success"`
		Data    map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &selfResult))
	require.True(t, selfResult.Success, response.Body.String())
	assert.EqualValues(t, 1, selfResult.Data["aff_count"])

	// 后台用户列表、搜索、用户详情统一使用实时统计值。
	listRecorder := httptest.NewRecorder()
	listCtx, _ := gin.CreateTestContext(listRecorder)
	listCtx.Request = httptest.NewRequest(http.MethodGet, "/api/user/?p=1&page_size=10", nil)
	listCtx.Set("role", common.RoleRootUser)
	GetAllUsers(listCtx)
	listBody := listRecorder.Body.String()
	assert.Contains(t, listBody, `"aff_count":1`)

	searchRecorder := httptest.NewRecorder()
	searchCtx, _ := gin.CreateTestContext(searchRecorder)
	searchCtx.Request = httptest.NewRequest(http.MethodGet, "/api/user/search?keyword=inviter-controller", nil)
	searchCtx.Set("role", common.RoleRootUser)
	SearchUsers(searchCtx)
	searchResult := struct {
		Success bool `json:"success"`
		Data    struct {
			Items []map[string]any `json:"items"`
		} `json:"data"`
	}{}
	require.NoError(t, common.Unmarshal(searchRecorder.Body.Bytes(), &searchResult))
	require.True(t, searchResult.Success, searchRecorder.Body.String())
	var found map[string]any
	for _, item := range searchResult.Data.Items {
		if item["username"] == "inviter-controller" {
			found = item
			break
		}
	}
	require.NotNil(t, found)
	assert.EqualValues(t, 1, found["aff_count"])

	detailRecorder := httptest.NewRecorder()
	detailCtx, _ := gin.CreateTestContext(detailRecorder)
	detailCtx.Request = httptest.NewRequest(http.MethodGet, "/api/user/"+strconv.Itoa(inviter.Id), nil)
	detailCtx.Params = gin.Params{{Key: "id", Value: strconv.Itoa(inviter.Id)}}
	detailCtx.Set("role", common.RoleRootUser)
	GetUser(detailCtx)
	detailResult := struct {
		Success bool           `json:"success"`
		Data    map[string]any `json:"data"`
	}{}
	require.NoError(t, common.Unmarshal(detailRecorder.Body.Bytes(), &detailResult))
	require.True(t, detailResult.Success, detailRecorder.Body.String())
	assert.EqualValues(t, 1, detailResult.Data["aff_count"])
}
