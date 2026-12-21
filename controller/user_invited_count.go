package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"

	"github.com/gin-gonic/gin"
)

// 邀请人数展示统一走按 inviter_id 的实时统计，不再读取 users.aff_count 的历史累加值；
// 逻辑集中在 model/user_invited_count.go，本文件只做接口层接入。

func fillUsersInvitedCounts(c *gin.Context, users []*model.User) bool {
	if err := model.FillInvitedUserCounts(users); err != nil {
		common.ApiError(c, err)
		return false
	}
	return true
}

// invitedCountForDisplay 返回用户实时邀请人数；查询失败时退回行内 aff_count，避免资料接口整体失败。
func invitedCountForDisplay(user *model.User) int {
	count, err := model.CountInvitedUsers(user.Id)
	if err != nil {
		common.SysLog(common.LogText("count invited users failed for user %d: %v", user.Id, err))
		return user.AffCount
	}
	return count
}
