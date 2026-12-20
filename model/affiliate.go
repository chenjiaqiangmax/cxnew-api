package model

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// AffQuotaTransfer records one transfer of invitation rebate quota into the
// user's wallet balance. Rows are written in the same transaction as the
// balance change so the ledger never disagrees with users.quota / aff_quota.
type AffQuotaTransfer struct {
	Id            int   `json:"id" gorm:"primaryKey"`
	UserId        int   `json:"user_id" gorm:"not null;index:idx_aff_quota_transfers_user_id_id,priority:1"`
	Quota         int64 `json:"quota" gorm:"type:bigint;not null"`
	AffQuotaAfter int64 `json:"aff_quota_after" gorm:"type:bigint;not null"`
	BalanceAfter  int64 `json:"balance_after" gorm:"type:bigint;not null"`
	CreatedAt     int64 `json:"created_at" gorm:"bigint;not null;index:idx_aff_quota_transfers_user_id_id,priority:2"`
}

func (AffQuotaTransfer) TableName() string {
	return "aff_quota_transfers"
}

var (
	// ErrNoAffiliateQuotaAvailable is returned when a transfer-all finds
	// nothing to move, including a repeated click after the balance hit zero.
	ErrNoAffiliateQuotaAvailable error = common.NewMessage("No referral rewards available to transfer")
	// ErrAffiliateQuotaInsufficient keeps the existing partial-transfer wording
	// so callers of /api/user/aff_transfer still see the same message.
	ErrAffiliateQuotaInsufficient error = common.NewMessage("Invitation quota is insufficient!")
)

// inviterRebate describes a recharge rebate credited to an inviter inside a
// top-up transaction. Callers log it only after that transaction commits.
type inviterRebate struct {
	InviterId int
	Quota     int
}

// transferAffQuotaToBalance moves requestedAmount (0 = all available) from
// users.aff_quota into users.quota and writes the ledger row atomically.
// The conditional UPDATE is the final guard for SQLite, where FOR UPDATE is a
// no-op: a concurrent or repeated caller affects zero rows and fails without
// double-crediting or driving aff_quota negative.
func transferAffQuotaToBalance(userId int, requestedAmount int) (*AffQuotaTransfer, error) {
	if userId <= 0 {
		return nil, common.NewMessage("ID is empty!")
	}
	var record *AffQuotaTransfer
	err := DB.Transaction(func(tx *gorm.DB) error {
		var user User
		if err := lockForUpdate(tx).First(&user, userId).Error; err != nil {
			return err
		}
		amount := requestedAmount
		if amount == 0 {
			amount = user.AffQuota
		}
		if amount <= 0 {
			return ErrNoAffiliateQuotaAvailable
		}
		if amount > user.AffQuota {
			return ErrAffiliateQuotaInsufficient
		}
		if user.Quota > common.MaxWalletQuota-amount {
			return ErrWalletQuotaLimitExceeded
		}
		result := tx.Model(&User{}).
			Where("id = ? AND aff_quota >= ? AND quota <= ?", userId, amount, common.MaxWalletQuota-amount).
			Updates(map[string]any{
				"aff_quota": gorm.Expr("aff_quota - ?", amount),
				"quota":     gorm.Expr("quota + ?", amount),
			})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrAffiliateQuotaInsufficient
		}
		record = &AffQuotaTransfer{
			UserId:        userId,
			Quota:         int64(amount),
			AffQuotaAfter: int64(user.AffQuota - amount),
			BalanceAfter:  int64(user.Quota + amount),
			CreatedAt:     common.GetTimestamp(),
		}
		return tx.Create(record).Error
	})
	if err != nil {
		return nil, err
	}
	return record, nil
}

// TransferAllAffQuotaToBalance converts the user's whole available invitation
// rebate quota into wallet balance and returns the created transfer record.
func TransferAllAffQuotaToBalance(userId int) (*AffQuotaTransfer, error) {
	record, err := transferAffQuotaToBalance(userId, 0)
	if err != nil {
		return nil, err
	}
	syncCreditUserQuotaCache(userId, int(record.Quota), common.LogText("affiliate transfer"))
	return record, nil
}

// GetUserAffQuotaTransfers returns the user's transfer records, newest first.
func GetUserAffQuotaTransfers(userId int, pageInfo *common.PageInfo) ([]*AffQuotaTransfer, int64, error) {
	var total int64
	if err := DB.Model(&AffQuotaTransfer{}).Where("user_id = ?", userId).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var records []*AffQuotaTransfer
	if err := DB.Where("user_id = ?", userId).
		Order("id desc").
		Limit(pageInfo.GetPageSize()).
		Offset(pageInfo.GetStartIdx()).
		Find(&records).Error; err != nil {
		return nil, 0, err
	}
	return records, total, nil
}

// accrueInviterRechargeRebate credits the inviter of userId with a percentage
// of the quota just credited by a top-up. It runs inside the top-up
// transaction so the rebate commits or rolls back with the top-up itself; a
// missing inviter, self-invite, disabled ratio, or unconfirmed payment
// compliance is skipped instead of failing the user's top-up.
func accrueInviterRechargeRebate(tx *gorm.DB, userId int, creditedQuota int) (inviterRebate, error) {
	ratio := operation_setting.GetInviteRechargeRebateRatio()
	if ratio <= 0 || creditedQuota <= 0 || !operation_setting.IsPaymentComplianceConfirmed() {
		return inviterRebate{}, nil
	}
	var user User
	if err := tx.Select("id", "inviter_id").First(&user, userId).Error; err != nil {
		return inviterRebate{}, err
	}
	if user.InviterId <= 0 || user.InviterId == userId {
		return inviterRebate{}, nil
	}
	rebateQuota, err := common.WalletQuotaFromDecimalStrict(
		decimal.NewFromInt(int64(creditedQuota)).
			Mul(decimal.NewFromFloat(ratio)).
			Div(decimal.NewFromInt(100)),
	)
	if err != nil || rebateQuota <= 0 {
		return inviterRebate{}, nil
	}
	result := tx.Model(&User{}).
		Where("id = ?", user.InviterId).
		Updates(map[string]any{
			"aff_quota":   gorm.Expr("aff_quota + ?", rebateQuota),
			"aff_history": gorm.Expr("aff_history + ?", rebateQuota),
		})
	if result.Error != nil {
		return inviterRebate{}, result.Error
	}
	if result.RowsAffected == 0 {
		return inviterRebate{}, nil
	}
	return inviterRebate{InviterId: user.InviterId, Quota: rebateQuota}, nil
}

// recordInviterRebateLog writes the inviter's system log after the top-up
// transaction committed, so a rolled-back top-up never leaves a log entry.
func recordInviterRebateLog(rebate inviterRebate) {
	if rebate.InviterId <= 0 || rebate.Quota <= 0 {
		return
	}
	RecordLog(rebate.InviterId, LogTypeSystem, common.NewMessage(
		"Recharge rebate from an invited user's top-up {{quota}}",
		map[string]any{"quota": logger.FormatQuota(rebate.Quota)},
	))
}
