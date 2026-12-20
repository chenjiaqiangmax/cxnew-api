package model

import (
	"errors"
	"math"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestAffiliateTransferAllMovesWholeBalanceAndRecordsLedger(t *testing.T) {
	truncateTables(t)
	user := User{
		Username:        "aff-transfer-all-user",
		Password:        "password",
		Status:          common.UserStatusEnabled,
		Quota:           1000,
		AffQuota:        800000,
		AffHistoryQuota: 800000,
	}
	require.NoError(t, DB.Create(&user).Error)

	record, err := TransferAllAffQuotaToBalance(user.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(800000), record.Quota)
	assert.Equal(t, int64(0), record.AffQuotaAfter)
	assert.Equal(t, int64(801000), record.BalanceAfter)

	var stored User
	require.NoError(t, DB.First(&stored, user.Id).Error)
	assert.Equal(t, 0, stored.AffQuota)
	assert.Equal(t, 801000, stored.Quota)
	assert.Equal(t, 800000, stored.AffHistoryQuota, "historical earned quota is not reduced by a transfer")

	records, total, err := GetUserAffQuotaTransfers(user.Id, &common.PageInfo{Page: 1, PageSize: 10})
	require.NoError(t, err)
	assert.Equal(t, int64(1), total)
	require.Len(t, records, 1)
	assert.Equal(t, int64(800000), records[0].Quota)
	assert.Equal(t, int64(801000), records[0].BalanceAfter)

	// A repeated or zero-balance click must fail without writing another row.
	_, err = TransferAllAffQuotaToBalance(user.Id)
	require.Error(t, err)
	assert.True(t, errors.Is(err, ErrNoAffiliateQuotaAvailable))

	records, total, err = GetUserAffQuotaTransfers(user.Id, &common.PageInfo{Page: 1, PageSize: 10})
	require.NoError(t, err)
	assert.Equal(t, int64(1), total)
	assert.Len(t, records, 1)
	require.NoError(t, DB.First(&stored, user.Id).Error)
	assert.Equal(t, 801000, stored.Quota)

	blank := User{Username: "aff-transfer-empty-user", Password: "password", Status: common.UserStatusEnabled, AffCode: "empty-aff"}
	require.NoError(t, DB.Create(&blank).Error)
	_, err = TransferAllAffQuotaToBalance(blank.Id)
	assert.True(t, errors.Is(err, ErrNoAffiliateQuotaAvailable))
	_, total, err = GetUserAffQuotaTransfers(blank.Id, &common.PageInfo{Page: 1, PageSize: 10})
	require.NoError(t, err)
	assert.Zero(t, total)
}

func TestAffiliatePartialTransferRejectsZeroAndInsufficientWithoutLedger(t *testing.T) {
	truncateTables(t)
	user := User{
		Username:        "aff-partial-user",
		Password:        "password",
		Status:          common.UserStatusEnabled,
		AffQuota:        800000,
		AffHistoryQuota: 800000,
	}
	require.NoError(t, DB.Create(&user).Error)

	err := user.TransferAffQuotaToQuota(0)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "Minimum transfer quota")

	err = user.TransferAffQuotaToQuota(900000)
	require.Error(t, err)
	assert.True(t, errors.Is(err, ErrAffiliateQuotaInsufficient))

	var stored User
	require.NoError(t, DB.First(&stored, user.Id).Error)
	assert.Equal(t, 800000, stored.AffQuota)
	assert.Equal(t, 0, stored.Quota)
	_, total, err := GetUserAffQuotaTransfers(user.Id, &common.PageInfo{Page: 1, PageSize: 10})
	require.NoError(t, err)
	assert.Zero(t, total, "rejected transfers must not write a ledger row")

	require.NoError(t, user.TransferAffQuotaToQuota(500000))
	require.NoError(t, DB.First(&stored, user.Id).Error)
	assert.Equal(t, 300000, stored.AffQuota)
	assert.Equal(t, 500000, stored.Quota)
	records, total, err := GetUserAffQuotaTransfers(user.Id, &common.PageInfo{Page: 1, PageSize: 10})
	require.NoError(t, err)
	require.Equal(t, int64(1), total)
	require.Len(t, records, 1)
	assert.Equal(t, int64(300000), records[0].AffQuotaAfter)
}

func TestAffiliateTransferAllConcurrentRequestsCreditOnce(t *testing.T) {
	truncateTables(t)
	user := User{
		Username:        "aff-concurrent-user",
		Password:        "password",
		Status:          common.UserStatusEnabled,
		AffQuota:        800000,
		AffHistoryQuota: 800000,
	}
	require.NoError(t, DB.Create(&user).Error)

	const goroutines = 5
	var wg sync.WaitGroup
	wins := make([]bool, goroutines)
	rebates := make([]*AffQuotaTransfer, goroutines)
	wg.Add(goroutines)
	for i := range goroutines {
		go func(idx int) {
			defer wg.Done()
			record, err := TransferAllAffQuotaToBalance(user.Id)
			if err == nil {
				wins[idx] = true
				rebates[idx] = record
			}
		}(i)
	}
	wg.Wait()

	winCount := 0
	for i, won := range wins {
		if won {
			winCount++
			require.NotNil(t, rebates[i])
			assert.Equal(t, int64(800000), rebates[i].Quota)
		}
	}
	assert.Equal(t, 1, winCount, "exactly one concurrent transfer-all may succeed")

	var stored User
	require.NoError(t, DB.First(&stored, user.Id).Error)
	assert.Equal(t, 800000, stored.Quota)
	assert.Equal(t, 0, stored.AffQuota)
	_, total, err := GetUserAffQuotaTransfers(user.Id, &common.PageInfo{Page: 1, PageSize: 10})
	require.NoError(t, err)
	assert.Equal(t, int64(1), total)
}

func TestInviteRechargeRebateAccrualAndRatioChanges(t *testing.T) {
	truncateTables(t)
	payment := operation_setting.GetPaymentSetting()
	oldConfirmed, oldVersion := payment.ComplianceConfirmed, payment.ComplianceTermsVersion
	quotaSetting := operation_setting.GetQuotaSetting()
	oldRatio := quotaSetting.InviteRechargeRebateRatio
	t.Cleanup(func() {
		payment.ComplianceConfirmed, payment.ComplianceTermsVersion = oldConfirmed, oldVersion
		quotaSetting.InviteRechargeRebateRatio = oldRatio
	})
	payment.ComplianceConfirmed, payment.ComplianceTermsVersion = true, operation_setting.CurrentComplianceTermsVersion

	inviter := User{Username: "rebate-inviter", Password: "password", Status: common.UserStatusEnabled, AffCode: "rebate-aff"}
	require.NoError(t, DB.Create(&inviter).Error)
	invitee := User{Username: "rebate-invitee", Password: "password", Status: common.UserStatusEnabled, InviterId: inviter.Id}
	require.NoError(t, DB.Create(&invitee).Error)

	accrue := func(credited int) inviterRebate {
		t.Helper()
		var rebate inviterRebate
		require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
			var err error
			rebate, err = creditTopUpQuota(tx, invitee.Id, credited, nil)
			return err
		}))
		recordInviterRebateLog(rebate)
		return rebate
	}

	// Ratio 0 (default) disables recharge rebates.
	quotaSetting.InviteRechargeRebateRatio = 0
	rebate := accrue(500000)
	assert.Zero(t, rebate.Quota)
	var stored User
	require.NoError(t, DB.First(&stored, inviter.Id).Error)
	assert.Equal(t, 0, stored.AffQuota)

	// 10% of 500000 = 50000, credited to aff_quota and aff_history together.
	quotaSetting.InviteRechargeRebateRatio = 10
	rebate = accrue(500000)
	assert.Equal(t, inviter.Id, rebate.InviterId)
	assert.Equal(t, 50000, rebate.Quota)
	require.NoError(t, DB.First(&stored, inviter.Id).Error)
	assert.Equal(t, 50000, stored.AffQuota)
	assert.Equal(t, 50000, stored.AffHistoryQuota)

	// Changing the ratio only affects new top-ups; existing history is kept.
	quotaSetting.InviteRechargeRebateRatio = 20
	rebate = accrue(500000)
	assert.Equal(t, 100000, rebate.Quota)
	require.NoError(t, DB.First(&stored, inviter.Id).Error)
	assert.Equal(t, 150000, stored.AffQuota)
	assert.Equal(t, 150000, stored.AffHistoryQuota)

	// 10% of 500005 rounds half away from zero to 50001.
	quotaSetting.InviteRechargeRebateRatio = 10
	rebate = accrue(500005)
	assert.Equal(t, 50001, rebate.Quota)
	require.NoError(t, DB.First(&stored, inviter.Id).Error)
	assert.Equal(t, 200001, stored.AffHistoryQuota)

	// A rebate below 1 quota unit is skipped.
	quotaSetting.InviteRechargeRebateRatio = 1
	rebate = accrue(1)
	assert.Zero(t, rebate.Quota)

	// Unconfirmed compliance disables accrual even with a positive ratio.
	quotaSetting.InviteRechargeRebateRatio = 10
	payment.ComplianceConfirmed = false
	rebate = accrue(500000)
	assert.Zero(t, rebate.Quota)
	payment.ComplianceConfirmed = true

	// Users without an inviter accrue nothing.
	orphan := User{Username: "rebate-orphan", Password: "password", Status: common.UserStatusEnabled, AffCode: "orphan-aff"}
	require.NoError(t, DB.Create(&orphan).Error)
	var orphanRebate inviterRebate
	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
		var err error
		orphanRebate, err = creditTopUpQuota(tx, orphan.Id, 500000, nil)
		return err
	}))
	assert.Zero(t, orphanRebate.Quota)
	require.NoError(t, DB.First(&stored, inviter.Id).Error)
	assert.Equal(t, 200001, stored.AffHistoryQuota)
}

func TestInviteRechargeRebateRatioValidation(t *testing.T) {
	for _, valid := range []string{"0", "10", "12.5", "100"} {
		assert.NoError(t, operation_setting.ValidateQuotaOption("quota_setting.invite_recharge_rebate_ratio", valid), valid)
	}
	for _, invalid := range []string{"-1", "100.01", "150", "NaN", "Inf", "+Inf", "", "abc"} {
		assert.Error(t, operation_setting.ValidateQuotaOption("quota_setting.invite_recharge_rebate_ratio", invalid), invalid)
	}

	quotaSetting := operation_setting.GetQuotaSetting()
	oldRatio := quotaSetting.InviteRechargeRebateRatio
	t.Cleanup(func() { quotaSetting.InviteRechargeRebateRatio = oldRatio })
	for _, invalid := range []float64{-1, 100.01, math.Inf(1), math.NaN()} {
		quotaSetting.InviteRechargeRebateRatio = invalid
		assert.Zero(t, operation_setting.GetInviteRechargeRebateRatio(), "%v", invalid)
	}
	quotaSetting.InviteRechargeRebateRatio = 10
	assert.Equal(t, 10.0, operation_setting.GetInviteRechargeRebateRatio())
}
