package service

import (
	"bufio"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/setting/system_setting"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// A low-balance reminder goes out once, on the charge that takes a wallet or
// subscription balance below the threshold. A balance already below it earns
// nothing more until a top-up lifts it back above the line. The site switch
// and the user's switch both turn reminders off; a user who never chose gets
// them.
func TestQuotaReminderFiresOncePerDrop(t *testing.T) {
	previousEnabled, previousThreshold := common.QuotaRemindEnabled, common.QuotaRemindThreshold
	t.Cleanup(func() {
		common.QuotaRemindEnabled, common.QuotaRemindThreshold = previousEnabled, previousThreshold
	})
	common.QuotaRemindThreshold = 1000
	on, off := true, false
	// changes move the balance from start: negative ones are charges, which
	// may remind; positive ones are top-ups. want holds one entry per charge.
	for _, tc := range []struct {
		name        string
		siteEnabled bool
		setting     dto.UserSetting
		start       int64
		changes     []int64
		want        []bool
	}{
		{
			name:        "never chosen: one reminder per drop, again after a top-up",
			siteEnabled: true,
			start:       1500,
			changes:     []int64{-400, -200, -300, +1500, -1200},
			want:        []bool{false, true, false, true},
		},
		{
			name:        "switched on with its own threshold",
			siteEnabled: true,
			setting:     dto.UserSetting{QuotaWarningEnabled: &on, QuotaWarningThreshold: 5000},
			start:       6000,
			changes:     []int64{-500, -600, -2000},
			want:        []bool{false, true, false},
		},
		{
			name:        "a charge that lands exactly on the threshold does not remind",
			siteEnabled: true,
			start:       1200,
			changes:     []int64{-200, -1},
			want:        []bool{false, true},
		},
		{
			name:        "user switched off",
			siteEnabled: true,
			setting:     dto.UserSetting{QuotaWarningEnabled: &off},
			start:       1500,
			changes:     []int64{-600},
			want:        []bool{false},
		},
		{
			name:    "site switched off",
			setting: dto.UserSetting{QuotaWarningEnabled: &on},
			start:   1500,
			changes: []int64{-600},
			want:    []bool{false},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			common.QuotaRemindEnabled = tc.siteEnabled
			got := make([]bool, 0, len(tc.want))
			balance := tc.start
			for _, change := range tc.changes {
				if change < 0 {
					got = append(got, quotaReminderDue(tc.setting, balance, balance+change))
				}
				balance += change
			}
			assert.Equal(t, tc.want, got)
		})
	}
}

type emailNotifyTransport func(*http.Request) (*http.Response, error)

func (transport emailNotifyTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return transport(request)
}

// smtpNotifyServer is a minimal plaintext SMTP peer used to observe the exact
// message sendEmailNotify hands to the SMTP provider. It captures RCPT TO and
// the DATA payload so tests can assert recipient and MIME structure.
type smtpNotifyServer struct {
	listener net.Listener
	host     string
	port     int
	messages chan string
	rcpts    chan string
}

func startSMTPNotifyServer(t *testing.T) *smtpNotifyServer {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	host, portText, err := net.SplitHostPort(listener.Addr().String())
	require.NoError(t, err)
	port, err := strconv.Atoi(portText)
	require.NoError(t, err)
	server := &smtpNotifyServer{
		listener: listener,
		host:     host,
		port:     port,
		messages: make(chan string, 1),
		rcpts:    make(chan string, 1),
	}
	go server.serve()
	return server
}

func (s *smtpNotifyServer) close() {
	_ = s.listener.Close()
}

func (s *smtpNotifyServer) serve() {
	conn, err := s.listener.Accept()
	if err != nil {
		return
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
	rw := bufio.NewReadWriter(bufio.NewReader(conn), bufio.NewWriter(conn))
	write := func(line string) bool {
		if _, err := rw.WriteString(line + "\r\n"); err != nil {
			return false
		}
		return rw.Flush() == nil
	}
	if !write("220 fake ESMTP") {
		return
	}
	for {
		line, err := rw.ReadString('\n')
		if err != nil {
			return
		}
		command := strings.TrimRight(line, "\r\n")
		upper := strings.ToUpper(command)
		switch {
		case strings.HasPrefix(upper, "EHLO"):
			if !write("250-fake") || !write("250 8BITMIME") {
				return
			}
		case strings.HasPrefix(upper, "HELO"):
			if !write("250 fake") {
				return
			}
		case strings.HasPrefix(upper, "MAIL FROM:"):
			if !write("250 OK") {
				return
			}
		case strings.HasPrefix(upper, "RCPT TO:"):
			select {
			case s.rcpts <- command:
			default:
			}
			if !write("250 OK") {
				return
			}
		case upper == "DATA":
			if !write("354 go ahead") {
				return
			}
			var data strings.Builder
			for {
				dataLine, err := rw.ReadString('\n')
				if err != nil {
					return
				}
				if strings.TrimRight(dataLine, "\r\n") == "." {
					break
				}
				data.WriteString(dataLine)
			}
			select {
			case s.messages <- data.String():
			default:
			}
			if !write("250 OK") {
				return
			}
		case upper == "QUIT":
			write("221 Bye")
			return
		default:
			if !write("250 OK") {
				return
			}
		}
	}
}

// NotifyUser's email branch goes through common.SendEmail: it uses the
// notification email when set, falls back to the account email, and sends a
// plain HTML message without an attachments field.
func TestNotifyUserEmailSendsPlainHTML(t *testing.T) {
	previousOptions, previousTransport := common.OptionMap, http.DefaultTransport
	previousLimit := constant.NotifyLimitCount
	common.OptionMapRWMutex.Lock()
	common.OptionMap = map[string]string{"EmailProvider": "resend", "ResendApiKey": "test-key", "ResendFrom": "sender@example.com"}
	common.OptionMapRWMutex.Unlock()
	constant.NotifyLimitCount = 100
	t.Cleanup(func() {
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previousOptions
		common.OptionMapRWMutex.Unlock()
		http.DefaultTransport = previousTransport
		constant.NotifyLimitCount = previousLimit
	})

	var requestCount int
	var rawBody string
	var payload struct {
		To          []string `json:"to"`
		Subject     string   `json:"subject"`
		HTML        string   `json:"html"`
		Attachments []any    `json:"attachments"`
	}
	http.DefaultTransport = emailNotifyTransport(func(request *http.Request) (*http.Response, error) {
		requestCount++
		body, err := io.ReadAll(request.Body)
		require.NoError(t, err)
		rawBody = string(body)
		require.NoError(t, common.Unmarshal(body, &payload))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"id":"notify-test-id"}`)), Header: make(http.Header)}, nil
	})

	err := NotifyUser(990001, "owner@example.com", dto.UserSetting{
		NotifyType:        dto.NotifyTypeEmail,
		NotificationEmail: "notify@example.com",
	}, dto.NewNotify(dto.NotifyTypeQuotaExceed, "余额不足", "<p>剩余 {{value}} 额度</p>", []any{12}))
	require.NoError(t, err)
	require.Equal(t, 1, requestCount)
	assert.Equal(t, []string{"notify@example.com"}, payload.To)
	assert.Equal(t, "余额不足", payload.Subject)
	assert.Equal(t, "<p>剩余 12 额度</p>", payload.HTML)
	assert.Empty(t, payload.Attachments)
	assert.NotContains(t, rawBody, `"attachments"`)

	// Without a notification email the account email is used.
	payload.To = nil
	err = NotifyUser(990002, "account@example.com", dto.UserSetting{NotifyType: dto.NotifyTypeEmail},
		dto.NewNotify(dto.NotifyTypeQuotaExceed, "余额不足", "<p>剩余 {{value}} 额度</p>", []any{3}))
	require.NoError(t, err)
	require.Equal(t, 2, requestCount)
	assert.Equal(t, []string{"account@example.com"}, payload.To)
	assert.Equal(t, "<p>剩余 3 额度</p>", payload.HTML)

	// With no address at all it skips delivery without calling the provider.
	err = NotifyUser(990003, "", dto.UserSetting{NotifyType: dto.NotifyTypeEmail},
		dto.NewNotify(dto.NotifyTypeQuotaExceed, "余额不足", "<p>no address</p>", nil))
	require.NoError(t, err)
	assert.Equal(t, 2, requestCount)
}

// NotifyUser's email branch with the SMTP provider set reaches the configured
// SMTP server through sendEmailNotify: the notification email becomes RCPT TO,
// placeholder values are substituted, and the message stays single-part HTML
// with no attachment structure.
func TestNotifyUserEmailSendsPlainHTMLThroughSMTP(t *testing.T) {
	previousOptions, previousLimit := common.OptionMap, constant.NotifyLimitCount
	previousServer, previousPort := common.SMTPServer, common.SMTPPort
	previousSSL, previousStartTLS := common.SMTPSSLEnabled, common.SMTPStartTLSEnabled
	previousInsecure, previousForceLogin := common.SMTPInsecureSkipVerify, common.SMTPForceAuthLogin
	previousAccount, previousFrom, previousToken := common.SMTPAccount, common.SMTPFrom, common.SMTPToken
	previousSystemName := common.SystemName
	t.Cleanup(func() {
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previousOptions
		common.OptionMapRWMutex.Unlock()
		constant.NotifyLimitCount = previousLimit
		common.SMTPServer, common.SMTPPort = previousServer, previousPort
		common.SMTPSSLEnabled, common.SMTPStartTLSEnabled = previousSSL, previousStartTLS
		common.SMTPInsecureSkipVerify, common.SMTPForceAuthLogin = previousInsecure, previousForceLogin
		common.SMTPAccount, common.SMTPFrom, common.SMTPToken = previousAccount, previousFrom, previousToken
		common.SystemName = previousSystemName
	})
	common.OptionMapRWMutex.Lock()
	common.OptionMap = map[string]string{"EmailProvider": "smtp"}
	common.OptionMapRWMutex.Unlock()
	constant.NotifyLimitCount = 100

	server := startSMTPNotifyServer(t)
	t.Cleanup(server.close)
	common.SMTPServer = server.host
	common.SMTPPort = server.port
	common.SMTPSSLEnabled = false
	common.SMTPStartTLSEnabled = false
	common.SMTPInsecureSkipVerify = false
	common.SMTPForceAuthLogin = false
	common.SMTPAccount = ""
	common.SMTPFrom = "sender@example.com"
	common.SMTPToken = ""
	common.SystemName = "New API"

	err := NotifyUser(990101, "owner@example.com", dto.UserSetting{
		NotifyType:        dto.NotifyTypeEmail,
		NotificationEmail: "notify@example.com",
	}, dto.NewNotify(dto.NotifyTypeQuotaExceed, "余额不足", "<p>剩余 {{value}} 额度</p>", []any{12}))
	require.NoError(t, err)

	select {
	case rcpt := <-server.rcpts:
		assert.Equal(t, "RCPT TO:<notify@example.com>", rcpt)
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for SMTP RCPT TO")
	}

	var raw string
	select {
	case raw = <-server.messages:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for SMTP DATA")
	}
	message, err := mail.ReadMessage(strings.NewReader(raw))
	require.NoError(t, err)
	assert.Equal(t, "notify@example.com", message.Header.Get("To"))
	assert.Equal(t, "New API <sender@example.com>", message.Header.Get("From"))
	subject, err := new(mime.WordDecoder).DecodeHeader(message.Header.Get("Subject"))
	require.NoError(t, err)
	assert.Equal(t, "余额不足", subject)
	assert.Equal(t, "text/html; charset=UTF-8", message.Header.Get("Content-Type"))
	assert.Empty(t, message.Header.Get("Content-Disposition"))
	body, err := io.ReadAll(message.Body)
	require.NoError(t, err)
	assert.Equal(t, "<p>剩余 12 额度</p>", strings.TrimRight(string(body), "\r\n"))
	assert.NotContains(t, raw, "multipart")
	assert.NotContains(t, raw, "MIME-Version")
}

// Channel notices go to every enabled administrator whose channel switch is
// on, in that administrator's saved language. Until an administrator chooses,
// root receives them and other administrators do not; other users never do.
func TestChannelNoticesFollowEachAdministratorsSwitch(t *testing.T) {
	previousDB := model.DB
	previousCache, previousRedis := common.MemoryCacheEnabled, common.RedisEnabled
	previousNotifyLimit := constant.NotifyLimitCount
	previousClient, previousWorker := httpClient, system_setting.WorkerUrl
	fetch := system_setting.GetFetchSetting()
	previousFetch := *fetch
	t.Cleanup(func() {
		model.DB = previousDB
		common.MemoryCacheEnabled, common.RedisEnabled = previousCache, previousRedis
		constant.NotifyLimitCount = previousNotifyLimit
		httpClient, system_setting.WorkerUrl = previousClient, previousWorker
		*fetch = previousFetch
	})
	database, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := database.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { require.NoError(t, sqlDB.Close()) })
	require.NoError(t, database.AutoMigrate(&model.Channel{}, &model.Ability{}, &model.User{}))
	model.DB = database
	common.MemoryCacheEnabled, common.RedisEnabled = false, false
	constant.NotifyLimitCount = 100

	var mutex sync.Mutex
	received := map[string][]string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload WebhookPayload
		if err := common.DecodeJson(r.Body, &payload); err == nil {
			mutex.Lock()
			recipient := strings.TrimPrefix(r.URL.Path, "/")
			received[recipient] = append(received[recipient], payload.Type+" "+payload.Title)
			mutex.Unlock()
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	t.Cleanup(server.Close)
	httpClient, system_setting.WorkerUrl = server.Client(), ""
	fetch.EnableSSRFProtection = false

	on, off := true, false
	for _, user := range []struct {
		name     string
		role     int
		status   int
		receives *bool
		language string
	}{
		{"root-never-chose", common.RoleRootUser, common.UserStatusEnabled, nil, ""},
		{"root-turned-off", common.RoleRootUser, common.UserStatusEnabled, &off, ""},
		{"admin-never-chose", common.RoleAdminUser, common.UserStatusEnabled, nil, ""},
		{"admin-turned-on", common.RoleAdminUser, common.UserStatusEnabled, &on, "zhCN"},
		{"disabled-admin-turned-on", common.RoleAdminUser, common.UserStatusDisabled, &on, ""},
		{"user-with-switch-stored-on", common.RoleCommonUser, common.UserStatusEnabled, &on, ""},
	} {
		setting, err := common.Marshal(dto.UserSetting{
			NotifyType:           dto.NotifyTypeWebhook,
			WebhookUrl:           server.URL + "/" + user.name,
			ChannelNotifyEnabled: user.receives,
			Language:             user.language,
		})
		require.NoError(t, err)
		require.NoError(t, database.Create(&model.User{Username: user.name, Role: user.role, Status: user.status, Setting: string(setting), AffCode: user.name}).Error)
	}
	channel := &model.Channel{Name: "notice-review", Key: "fixture-key", Type: 1, Status: common.ChannelStatusEnabled, Group: "default", Models: "test-model"}
	require.NoError(t, channel.Insert())

	DisableChannel(types.ChannelError{ChannelId: channel.Id, ChannelName: channel.Name, AutoBan: true}, "upstream failed")
	EnableChannel(channel.Id, "", channel.Name)
	NotifyChannelWatchers(dto.NotifyTypeChannelTest, func(lang string) (string, string) {
		return i18n.Translate(lang, i18n.MsgChannelTestCompletedSubject), i18n.Translate(lang, i18n.MsgChannelTestCompletedContent)
	})

	disabledType := formatNotifyType(channel.Id, common.ChannelStatusAutoDisabled)
	enabledType := formatNotifyType(channel.Id, common.ChannelStatusEnabled)
	assert.Equal(t, map[string][]string{
		"root-never-chose": {
			fmt.Sprintf(`%s Channel "notice-review" (#%d) has been disabled`, disabledType, channel.Id),
			fmt.Sprintf(`%s Channel "notice-review" (#%d) has been enabled`, enabledType, channel.Id),
			"channel_test Channel test completed",
		},
		"admin-turned-on": {
			fmt.Sprintf("%s 通道「notice-review」（#%d）已被禁用", disabledType, channel.Id),
			fmt.Sprintf("%s 通道「notice-review」（#%d）已被启用", enabledType, channel.Id),
			"channel_test 通道测试完成",
		},
	}, received)
}
