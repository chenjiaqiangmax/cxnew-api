package middleware

import (
	"bytes"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
)

// capClient reuses connections to the capd server. The endpoint is configured
// at runtime, so the client is shared across requests rather than bound to one
// host.
var capClient = &http.Client{
	Timeout:   10 * time.Second,
	Transport: capTransport{},
	CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

// capTransport keeps a pooled transport for capd when the default transport is
// the standard one, and defers to a replaced http.DefaultTransport otherwise
// (tests swap the default transport to intercept outbound HTTP).
type capTransport struct{}

var capPooledTransport = func() *http.Transport {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.MaxIdleConns = 32
	transport.MaxIdleConnsPerHost = 16
	transport.IdleConnTimeout = 90 * time.Second
	transport.ForceAttemptHTTP2 = true
	return transport
}()

func (capTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if _, ok := http.DefaultTransport.(*http.Transport); ok {
		return capPooledTransport.RoundTrip(req)
	}
	return http.DefaultTransport.RoundTrip(req)
}

// CapCheck verifies the Cap token supplied as the "turnstile" query parameter
// against the capd siteverify endpoint. The query parameter name stays
// "turnstile" so existing clients, log redaction and tests keep working.
func CapCheck() gin.HandlerFunc {
	return func(c *gin.Context) {
		common.OptionMapRWMutex.RLock()
		enabled := common.CapCheckEnabled
		endpoint, siteKey, secret := common.CapEndpoint, common.CapSiteKey, common.CapSecretKey
		common.OptionMapRWMutex.RUnlock()
		if !enabled {
			c.Next()
			return
		}
		token := strings.TrimSpace(c.Query("turnstile"))
		if token == "" {
			common.ApiErrorT(c, "Cap token is empty")
			c.Abort()
			return
		}
		if !verifyCap(c, endpoint, siteKey, secret, token) {
			common.ApiErrorT(c, "Cap verification failed, please refresh and try again!")
			c.Abort()
			return
		}
		c.Next()
	}
}

// verifyCap posts the token to <endpoint>/<siteKey>/siteverify and accepts the
// request only on HTTP 200 with {"success": true}. Every other outcome (missing
// configuration, network error, non-200, malformed body, success:false) fails
// closed.
func verifyCap(c *gin.Context, endpoint, siteKey, secret, token string) bool {
	endpoint = strings.TrimRight(strings.TrimSpace(endpoint), "/")
	siteKey = strings.TrimSpace(siteKey)
	if endpoint == "" || siteKey == "" || strings.TrimSpace(secret) == "" || len(token) > 2048 {
		return false
	}
	payload, err := common.Marshal(map[string]string{
		"secret":   secret,
		"response": token,
	})
	if err != nil {
		return false
	}
	req, err := http.NewRequestWithContext(c.Request.Context(), http.MethodPost,
		endpoint+"/"+siteKey+"/siteverify", bytes.NewReader(payload))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := capClient.Do(req)
	if err != nil {
		common.SysError(common.LogText("Cap verification request failed"))
		return false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		common.SysError(common.LogText("Cap verification returned HTTP %d", resp.StatusCode))
		return false
	}
	var result struct {
		Success bool `json:"success"`
	}
	return common.DecodeJsonBody(io.LimitReader(resp.Body, 64<<10), &result) == nil && result.Success
}
