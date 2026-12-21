package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCountInvitedUsersIndependentOfInviterReward(t *testing.T) {
	truncateTables(t)
	payment := operation_setting.GetPaymentSetting()
	oldConfirmed, oldVersion := payment.ComplianceConfirmed, payment.ComplianceTermsVersion
	oldInviterQuota := common.QuotaForInviter
	oldNewUserQuota := common.QuotaForNewUser
	oldInviteeQuota := common.QuotaForInvitee
	t.Cleanup(func() {
		payment.ComplianceConfirmed, payment.ComplianceTermsVersion = oldConfirmed, oldVersion
		common.QuotaForInviter = oldInviterQuota
		common.QuotaForNewUser = oldNewUserQuota
		common.QuotaForInvitee = oldInviteeQuota
	})
	// 奖励额度为 0 时也统计邀请人数；合规确认打开，证明不依赖 aff_count 累加列。
	payment.ComplianceConfirmed, payment.ComplianceTermsVersion = true, operation_setting.CurrentComplianceTermsVersion
	common.QuotaForInviter = 0
	common.QuotaForNewUser = 0
	common.QuotaForInvitee = 0

	inviter := User{Username: "inviter-zero-reward", Password: "password", Status: common.UserStatusEnabled, AffCode: "zero-reward-aff"}
	require.NoError(t, DB.Create(&inviter).Error)

	invitee := User{Username: "invitee-zero-reward", Password: "password", Status: common.UserStatusEnabled, InviterId: inviter.Id}
	require.NoError(t, invitee.Insert(inviter.Id))
	require.NotZero(t, invitee.Id)

	// 原有累加列在奖励额度为 0 时不会递增，这正是旧的展示一直为 0 的原因。
	var stored User
	require.NoError(t, DB.First(&stored, inviter.Id).Error)
	assert.Equal(t, 0, stored.AffCount, "aff_count accumulator must stay untouched when QuotaForInviter is 0")
	assert.Equal(t, 0, stored.AffQuota)

	// 实时统计按邀请关系返回 1。
	count, err := CountInvitedUsers(inviter.Id)
	require.NoError(t, err)
	assert.Equal(t, 1, count)

	require.NoError(t, FillInvitedUserCount(&stored))
	assert.Equal(t, 1, stored.AffCount)

	// 软删除的受邀用户不计入。
	require.NoError(t, DB.Delete(&invitee).Error)
	count, err = CountInvitedUsers(inviter.Id)
	require.NoError(t, err)
	assert.Equal(t, 0, count)
}

func TestFillInvitedUserCountsBatchesByInviter(t *testing.T) {
	truncateTables(t)

	inviterA := User{Username: "batch-inviter-a", Password: "password", Status: common.UserStatusEnabled, AffCode: "batch-a"}
	inviterB := User{Username: "batch-inviter-b", Password: "password", Status: common.UserStatusEnabled, AffCode: "batch-b"}
	solo := User{Username: "batch-solo", Password: "password", Status: common.UserStatusEnabled, AffCode: "batch-solo"}
	require.NoError(t, DB.Create(&inviterA).Error)
	require.NoError(t, DB.Create(&inviterB).Error)
	require.NoError(t, DB.Create(&solo).Error)

	for i, inviterId := range []int{inviterA.Id, inviterA.Id, inviterB.Id} {
		invitee := User{
			Username:  "batch-invitee-" + string(rune('a'+i)),
			Password:  "password",
			Status:    common.UserStatusEnabled,
			AffCode:   "batch-invitee-code-" + string(rune('a'+i)),
			InviterId: inviterId,
		}
		require.NoError(t, DB.Create(&invitee).Error)
	}

	// 预先写入错误的累加值，确认回填结果不读取该列。
	require.NoError(t, DB.Model(&User{}).Where("id IN ?", []int{inviterA.Id, inviterB.Id, solo.Id}).Update("aff_count", 99).Error)

	users := []*User{&inviterA, &inviterB, &solo}
	require.NoError(t, FillInvitedUserCounts(users))
	assert.Equal(t, 2, inviterA.AffCount)
	assert.Equal(t, 1, inviterB.AffCount)
	assert.Equal(t, 0, solo.AffCount)
}

func TestCountInvitedUsersEdgeCases(t *testing.T) {
	truncateTables(t)

	// 非法/空 inviter_id 直接返回 0，不查库。
	count, err := CountInvitedUsers(0)
	require.NoError(t, err)
	assert.Zero(t, count)
	count, err = CountInvitedUsers(-1)
	require.NoError(t, err)
	assert.Zero(t, count)

	// 空列表和 nil 元素不报错。
	var nilUsers []*User
	require.NoError(t, FillInvitedUserCounts(nilUsers))
	require.NoError(t, FillInvitedUserCount(nil))

	// 累加列有历史脏值（99）时，实时统计仍以邀请关系为准。
	inviter := User{Username: "edge-inviter", Password: "password", Status: common.UserStatusEnabled, AffCode: "edge-aff", AffCount: 99}
	require.NoError(t, DB.Create(&inviter).Error)
	for _, name := range []string{"edge-invitee-1", "edge-invitee-2"} {
		invitee := User{Username: name, Password: "password", Status: common.UserStatusEnabled, AffCode: "code-" + name, InviterId: inviter.Id}
		require.NoError(t, DB.Create(&invitee).Error)
	}
	count, err = CountInvitedUsers(inviter.Id)
	require.NoError(t, err)
	assert.Equal(t, 2, count, "stale accumulated aff_count must not leak into the live count")

	// 另一个用户邀请同一批人的数量互不影响。
	other := User{Username: "edge-other", Password: "password", Status: common.UserStatusEnabled, AffCode: "edge-other-aff"}
	require.NoError(t, DB.Create(&other).Error)
	count, err = CountInvitedUsers(other.Id)
	require.NoError(t, err)
	assert.Zero(t, count)
}
