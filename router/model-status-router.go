package router

import (
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/gin-gonic/gin"
)

// registerModelStatusRoutes 注册「分组 × 模型状态」只读路由。
//
// 挂在 /api/user 下，沿用个人自助路由的 UserAuth + DisableCache：页面只展示
// 当前用户可用分组内的模型，作用域在 controller 里按 GetUserUsableGroups 收敛。
func registerModelStatusRoutes(apiRouter *gin.RouterGroup) {
	modelStatusRoute := apiRouter.Group("/user")
	modelStatusRoute.Use(middleware.DisableCache(), middleware.UserAuth())
	{
		modelStatusRoute.GET("/model-status", controller.GetModelStatus)
	}
}
