package router

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
)

// 分组×模型状态页是只读的、但只对登录用户开放：接口挂在 /api/user 下，
// 和钱包、发票这类个人自助路由共用 UserAuth。这个用例守住「未登录被拒」，
// 避免以后有人为了省事把它挪到匿名路由上。
func TestModelStatusRequiresAuthentication(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	registerModelStatusRoutes(engine.Group("/api"))

	recorder := httptest.NewRecorder()
	engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/user/model-status", nil))
	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
}
