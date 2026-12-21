package controller

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
)

// etagNamespaceCommunityGroupQRCode namespaces the QR code ETag. Bump it if
// the served bytes ever change meaning for the same content.
const etagNamespaceCommunityGroupQRCode = "community-group-qrcode:v1"

// GetWeChatGroupQRCode serves the uploaded WeChat group QR code image. It is
// public (like /api/status) so visitors who are not signed in can scan it.
// Responses revalidate on every request via ETag: the admin re-uploads a QR
// code every 7 days, and a new upload must be visible immediately.
func GetWeChatGroupQRCode(c *gin.Context) {
	mediaType, data, ok := system_setting.DecodeWeChatGroupQRCode(system_setting.GetCommunityGroupSetting().WeChatGroupQRCode)
	if !ok {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	etag := common.ETagFor(etagNamespaceCommunityGroupQRCode, string(data))

	c.Header("ETag", etag)
	c.Header("Cache-Control", "no-cache")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Content-Security-Policy", "default-src 'none'")

	if common.ETagMatches(c.GetHeader("If-None-Match"), etag) {
		c.Status(http.StatusNotModified)
		// gin's response writer holds the status until something writes; an
		// empty 304 body never does, so flush the header now (a handler called
		// outside the engine would otherwise report 200).
		c.Writer.WriteHeaderNow()
		return
	}

	c.Data(http.StatusOK, mediaType, data)
}
