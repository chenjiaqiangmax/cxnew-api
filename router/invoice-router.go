package router

import (
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/gin-gonic/gin"
)

// registerInvoiceRoutes 注册客户发票相关的用户端与管理端路由。用户端挂在
// /api/user 下，沿用个人自助路由的 UserAuth + DisableCache；管理端挂在
// /api/invoice 下，使用 AdminAuth。访问令牌 scope 在 middleware/access_token_routes.go 声明。
func registerInvoiceRoutes(apiRouter *gin.RouterGroup) {
	userInvoiceRoute := apiRouter.Group("/user")
	userInvoiceRoute.Use(middleware.DisableCache(), middleware.UserAuth())
	{
		userInvoiceRoute.GET("/invoice_titles", controller.GetUserInvoiceTitles)
		userInvoiceRoute.POST("/invoice_titles", middleware.UserCriticalRateLimit("invoice"), controller.CreateUserInvoiceTitle)
		userInvoiceRoute.PUT("/invoice_titles/:id", middleware.UserCriticalRateLimit("invoice"), controller.UpdateUserInvoiceTitle)
		userInvoiceRoute.DELETE("/invoice_titles/:id", controller.DeleteUserInvoiceTitle)

		userInvoiceRoute.GET("/invoices", controller.GetUserInvoiceRequests)
		userInvoiceRoute.GET("/invoices/eligible_topups", controller.GetEligibleInvoiceTopUps)
		userInvoiceRoute.POST("/invoices", middleware.UserCriticalRateLimit("invoice"), controller.CreateUserInvoiceRequest)
		userInvoiceRoute.GET("/invoices/:id", controller.GetUserInvoiceRequest)
		userInvoiceRoute.POST("/invoices/:id/cancel", controller.CancelUserInvoiceRequest)
		userInvoiceRoute.GET("/invoices/:id/file", controller.DownloadUserInvoiceFile)
	}

	adminInvoiceRoute := apiRouter.Group("/invoice")
	adminInvoiceRoute.Use(middleware.DisableCache(), middleware.AdminAuth())
	{
		adminInvoiceRoute.GET("/requests", controller.GetAdminInvoiceRequests)
		adminInvoiceRoute.GET("/requests/:id", controller.GetAdminInvoiceRequest)
		adminInvoiceRoute.POST("/requests/:id/issue", controller.IssueInvoiceRequest)
		adminInvoiceRoute.POST("/requests/:id/reject", controller.RejectInvoiceRequest)
		adminInvoiceRoute.GET("/requests/:id/file", controller.DownloadAdminInvoiceFile)
		adminInvoiceRoute.POST("/webhook/test", controller.TestInvoiceWebhook)
	}
}
