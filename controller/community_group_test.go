package controller

import (
	"bytes"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func wechatGroupQRCodeURI(payload string) string {
	data := append([]byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}, []byte(payload)...)
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(data)
}

func TestCommunityGroupValidation(t *testing.T) {
	saved := *system_setting.GetCommunityGroupSetting()
	t.Cleanup(func() { *system_setting.GetCommunityGroupSetting() = saved })

	pngURI := wechatGroupQRCodeURI("qr-code")
	oversized := "data:image/png;base64," + base64.StdEncoding.EncodeToString(
		append([]byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}, make([]byte, system_setting.WeChatGroupQRCodeMaxBytes)...),
	)
	svgURI := "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte("<svg/>"))
	plainURI := "data:text/plain;base64," + base64.StdEncoding.EncodeToString([]byte("hello"))
	badMagicURI := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("not-a-png"))
	badBase64URI := "data:image/png;base64,!!!not-base64!!!"

	tests := []struct {
		name    string
		key     string
		value   string
		wantErr string
	}{
		{"numbers: empty clears", "community_group_setting.qq_group_number", "", ""},
		{"numbers: normal", "community_group_setting.qq_group_number", "123456789", ""},
		{"numbers: 32 runes", "community_group_setting.qq_group_number", strings.Repeat("1", 32), ""},
		{"numbers: 33 runes", "community_group_setting.qq_group_number", strings.Repeat("1", 33), "at most 32 characters"},
		{"numbers: newline", "community_group_setting.qq_group_number", "123\n456", "at most 32 characters"},

		{"url: empty clears", "community_group_setting.qq_group_share_url", "", ""},
		{"url: https", "community_group_setting.qq_group_share_url", "https://qm.qq.com/q/abc", ""},
		{"url: http", "community_group_setting.qq_group_share_url", "http://example.com/group", ""},
		{"url: no scheme", "community_group_setting.qq_group_share_url", "not-a-url", "absolute http:// or https:// URL"},
		{"url: ftp", "community_group_setting.qq_group_share_url", "ftp://example.com/x", "absolute http:// or https:// URL"},
		{"url: javascript", "community_group_setting.qq_group_share_url", "javascript:alert(1)", "absolute http:// or https:// URL"},
		{"url: host missing", "community_group_setting.qq_group_share_url", "https://", "absolute http:// or https:// URL"},

		{"qr: empty clears", "community_group_setting.wechat_group_qr_code", "", ""},
		{"qr: png", "community_group_setting.wechat_group_qr_code", pngURI, ""},
		{"qr: text data uri", "community_group_setting.wechat_group_qr_code", plainURI, "valid image"},
		{"qr: svg rejected", "community_group_setting.wechat_group_qr_code", svgURI, "valid image"},
		{"qr: wrong magic", "community_group_setting.wechat_group_qr_code", badMagicURI, "valid image"},
		{"qr: broken base64", "community_group_setting.wechat_group_qr_code", badBase64URI, "valid image"},
		{"qr: over 1 MiB", "community_group_setting.wechat_group_qr_code", oversized, "valid image"},

		{"qq switch: not a bool", "community_group_setting.qq_group_enabled", "yes", "true or false"},
		{"wechat switch: not a bool", "community_group_setting.wechat_group_enabled", "1", "true or false"},
		{"qq switch: off", "community_group_setting.qq_group_enabled", "false", ""},
		{"wechat switch: off", "community_group_setting.wechat_group_enabled", "false", ""},
		// Enabling before the prerequisite configuration exists is rejected.
		{"qq switch: on without config", "community_group_setting.qq_group_enabled", "true", "must be configured before enabling"},
		{"wechat switch: on without qr", "community_group_setting.wechat_group_enabled", "true", "must be uploaded before enabling"},
		{"unrelated key", "unrelated.setting", "anything", ""},
	}
	for _, testCase := range tests {
		t.Run(testCase.name, func(t *testing.T) {
			err := system_setting.ValidateCommunityGroupOption(testCase.key, testCase.value)
			if testCase.wantErr == "" {
				require.NoError(t, err)
				return
			}
			require.Error(t, err)
			assert.Contains(t, err.Error(), testCase.wantErr)
		})
	}

	// Once the prerequisites exist, enabling succeeds; clearing the QR code
	// afterwards is still allowed so it can be emptied with the switch off.
	settingForTest := system_setting.GetCommunityGroupSetting()
	settingForTest.QQGroupNumber = "123456789"
	settingForTest.QQGroupShareURL = "https://qm.qq.com/q/abc"
	settingForTest.WeChatGroupQRCode = pngURI
	require.NoError(t, system_setting.ValidateCommunityGroupOption("community_group_setting.qq_group_enabled", "true"))
	require.NoError(t, system_setting.ValidateCommunityGroupOption("community_group_setting.wechat_group_enabled", "true"))
	require.NoError(t, system_setting.ValidateCommunityGroupOption("community_group_setting.wechat_group_qr_code", ""))
}

func TestCommunityGroupOptionPersistenceAndStatus(t *testing.T) {
	previousConfig := config.GlobalConfig.ExportAllConfigs()
	saved := *system_setting.GetCommunityGroupSetting()
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(previousConfig))
		*system_setting.GetCommunityGroupSetting() = saved
	})

	qrOne := wechatGroupQRCodeURI("qr-one")
	qrTwo := wechatGroupQRCodeURI("qr-two")

	for _, dialect := range []struct{ kind, env string }{{"sqlite", ""}, {"mysql", "TEST_MYSQL_DSN"}, {"postgres", "TEST_POSTGRES_DSN"}} {
		t.Run(dialect.kind, func(t *testing.T) {
			if dialect.env != "" && os.Getenv(dialect.env) == "" {
				t.Skip("set " + dialect.env + " to run this database")
			}
			db := modelManagementDB(t, dialect.kind, os.Getenv(dialect.env))
			*system_setting.GetCommunityGroupSetting() = system_setting.CommunityGroupSetting{}

			put := func(key string, value any) bool {
				t.Helper()
				var response struct{ Success bool }
				modelManagementRequest(t, UpdateOption, http.MethodPut, "/api/option/", OptionUpdateRequest{
					Key:   key,
					Value: value,
				}, &response)
				return response.Success
			}
			optionValue := func(key string) string {
				t.Helper()
				var saved model.Option
				require.NoError(t, db.Where(&model.Option{Key: key}).First(&saved).Error)
				return saved.Value
			}

			// Nothing configured yet: enabling either entry must be rejected.
			assert.False(t, put("community_group_setting.qq_group_enabled", true))
			assert.False(t, put("community_group_setting.wechat_group_enabled", true))

			require.True(t, put("community_group_setting.qq_group_number", "123456789"))
			require.True(t, put("community_group_setting.qq_group_share_url", "https://qm.qq.com/q/abc"))
			require.True(t, put("community_group_setting.qq_group_enabled", true))
			require.True(t, put("community_group_setting.wechat_group_qr_code", qrOne))
			require.True(t, put("community_group_setting.wechat_group_enabled", true))

			assert.Equal(t, "123456789", optionValue("community_group_setting.qq_group_number"))
			assert.Equal(t, "https://qm.qq.com/q/abc", optionValue("community_group_setting.qq_group_share_url"))
			assert.Equal(t, "true", optionValue("community_group_setting.qq_group_enabled"))
			assert.Equal(t, qrOne, optionValue("community_group_setting.wechat_group_qr_code"))
			assert.Equal(t, "true", optionValue("community_group_setting.wechat_group_enabled"))

			status := system_setting.CommunityGroupStatus()
			assert.Equal(t, true, status["qq_group_enabled"])
			assert.Equal(t, "123456789", status["qq_group_number"])
			assert.Equal(t, "https://qm.qq.com/q/abc", status["qq_group_share_url"])
			assert.Equal(t, true, status["wechat_group_enabled"])
			assert.Equal(t, true, status["wechat_group_qr_code_configured"])
			assert.Equal(t, system_setting.WeChatGroupQRCodeURLPath, status["wechat_group_qr_code_url"])
			_, hasBase64 := status["wechat_group_qr_code"]
			assert.False(t, hasBase64, "status must not embed the QR code data URI")

			// Invalid saves are rejected and leave the previous value intact.
			assert.False(t, put("community_group_setting.qq_group_share_url", "not-a-url"))
			assert.Equal(t, "https://qm.qq.com/q/abc", optionValue("community_group_setting.qq_group_share_url"))
			assert.False(t, put("community_group_setting.wechat_group_qr_code", "data:image/svg+xml;base64,PHN2Zy8+"))
			assert.Equal(t, qrOne, optionValue("community_group_setting.wechat_group_qr_code"))

			// Replacing the QR code updates the persisted value.
			require.True(t, put("community_group_setting.wechat_group_qr_code", qrTwo))
			assert.Equal(t, qrTwo, optionValue("community_group_setting.wechat_group_qr_code"))

			// Clearing: switch off first, then empty the three fields.
			require.True(t, put("community_group_setting.qq_group_enabled", false))
			require.True(t, put("community_group_setting.qq_group_number", ""))
			require.True(t, put("community_group_setting.qq_group_share_url", ""))
			require.True(t, put("community_group_setting.wechat_group_enabled", false))
			require.True(t, put("community_group_setting.wechat_group_qr_code", ""))
			assert.Equal(t, "", optionValue("community_group_setting.qq_group_number"))
			assert.Equal(t, "", optionValue("community_group_setting.qq_group_share_url"))
			assert.Equal(t, "", optionValue("community_group_setting.wechat_group_qr_code"))
			cleared := system_setting.CommunityGroupStatus()
			assert.Equal(t, false, cleared["wechat_group_qr_code_configured"])
			assert.Equal(t, "", cleared["wechat_group_qr_code_url"])

			// Restart path: reload persisted rows into the config struct.
			require.True(t, put("community_group_setting.qq_group_number", "123456789"))
			require.True(t, put("community_group_setting.qq_group_share_url", "https://qm.qq.com/q/abc"))
			require.True(t, put("community_group_setting.qq_group_enabled", true))
			require.True(t, put("community_group_setting.wechat_group_qr_code", qrOne))
			require.True(t, put("community_group_setting.wechat_group_enabled", true))
			// Query by key values rather than a LIKE over the reserved `key`
			// column, whose quoting differs between MySQL/SQLite and PostgreSQL.
			keys := []string{
				"community_group_setting.qq_group_enabled",
				"community_group_setting.qq_group_number",
				"community_group_setting.qq_group_share_url",
				"community_group_setting.wechat_group_enabled",
				"community_group_setting.wechat_group_qr_code",
			}
			var stored []model.Option
			require.NoError(t, db.Where("key IN ?", keys).Find(&stored).Error)
			require.Len(t, stored, len(keys))
			reloaded := make(map[string]string, len(stored))
			for _, option := range stored {
				reloaded[option.Key] = option.Value
			}
			*system_setting.GetCommunityGroupSetting() = system_setting.CommunityGroupSetting{}
			require.NoError(t, config.GlobalConfig.LoadFromDB(reloaded))
			got := system_setting.GetCommunityGroupSetting()
			assert.True(t, got.QQGroupEnabled)
			assert.Equal(t, "123456789", got.QQGroupNumber)
			assert.Equal(t, "https://qm.qq.com/q/abc", got.QQGroupShareURL)
			assert.True(t, got.WeChatGroupEnabled)
			assert.Equal(t, qrOne, got.WeChatGroupQRCode)
		})
	}
}

func TestGetWeChatGroupQRCode(t *testing.T) {
	saved := *system_setting.GetCommunityGroupSetting()
	t.Cleanup(func() { *system_setting.GetCommunityGroupSetting() = saved })

	requestQRCode := func(ifNoneMatch string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		context, _ := gin.CreateTestContext(recorder)
		req := httptest.NewRequest(http.MethodGet, "/api/community_group/wechat_qrcode", nil)
		if ifNoneMatch != "" {
			req.Header.Set("If-None-Match", ifNoneMatch)
		}
		context.Request = req
		GetWeChatGroupQRCode(context)
		return recorder
	}

	*system_setting.GetCommunityGroupSetting() = system_setting.CommunityGroupSetting{}
	assert.Equal(t, http.StatusNotFound, requestQRCode("").Code)

	qrOne := wechatGroupQRCodeURI("qr-one")
	*system_setting.GetCommunityGroupSetting() = system_setting.CommunityGroupSetting{WeChatGroupQRCode: qrOne}
	first := requestQRCode("")
	require.Equal(t, http.StatusOK, first.Code)
	assert.Equal(t, "image/png", first.Header().Get("Content-Type"))
	assert.Equal(t, "no-cache", first.Header().Get("Cache-Control"))
	assert.Equal(t, "nosniff", first.Header().Get("X-Content-Type-Options"))
	assert.Equal(t, "default-src 'none'", first.Header().Get("Content-Security-Policy"))
	etag := first.Header().Get("ETag")
	// common.ETagFor issues a weak validator, matching the public-content
	// endpoint's format.
	require.True(t, strings.HasPrefix(etag, `W/"`) && strings.HasSuffix(etag, `"`))
	_, expectedBytes, ok := system_setting.DecodeWeChatGroupQRCode(qrOne)
	require.True(t, ok)
	assert.Equal(t, expectedBytes, first.Body.Bytes())

	notModified := requestQRCode(etag)
	assert.Equal(t, http.StatusNotModified, notModified.Code)
	assert.Empty(t, notModified.Body.Bytes())
	assert.Equal(t, etag, notModified.Header().Get("ETag"))

	// Replacing the QR code changes the ETag, so a stale If-None-Match gets the new image.
	qrTwo := wechatGroupQRCodeURI("qr-two")
	system_setting.GetCommunityGroupSetting().WeChatGroupQRCode = qrTwo
	replaced := requestQRCode(etag)
	require.Equal(t, http.StatusOK, replaced.Code)
	assert.NotEqual(t, etag, replaced.Header().Get("ETag"))
	_, expectedReplaced, _ := system_setting.DecodeWeChatGroupQRCode(qrTwo)
	assert.True(t, bytes.Equal(expectedReplaced, replaced.Body.Bytes()))
}
