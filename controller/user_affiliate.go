package controller

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"

	"github.com/gin-gonic/gin"
)

// TransferAllAffQuota moves the caller's whole available invitation rebate
// quota into their wallet balance and returns the created transfer record.
func TransferAllAffQuota(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}
	record, err := model.TransferAllAffQuotaToBalance(c.GetInt("id"))
	if err != nil {
		var message *common.Message
		if errors.As(err, &message) {
			common.ApiError(c, err)
			return
		}
		common.ApiErrorT(c, "Transfer failed {{error}}", map[string]any{"error": err.Error()})
		return
	}
	common.ApiSuccessT(c, "Transfer successful", gin.H{
		"quota":           record.Quota,
		"aff_quota_after": record.AffQuotaAfter,
		"balance_after":   record.BalanceAfter,
	})
}

// GetUserAffTransfers lists the caller's invitation-rebate transfers, newest first.
func GetUserAffTransfers(c *gin.Context) {
	userId := c.GetInt("id")
	pageInfo := common.GetPageQuery(c)
	records, total, err := model.GetUserAffQuotaTransfers(userId, pageInfo)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(records)
	common.ApiSuccess(c, pageInfo)
}
