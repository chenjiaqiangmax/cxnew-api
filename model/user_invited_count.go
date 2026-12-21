package model

// 邀请人数按邀请关系实时统计：COUNT(*) WHERE inviter_id = ?。
// 不依赖 users.aff_count 累加列——该列只在 QuotaForInviter > 0 且支付合规已确认时
// 才会由 inviteUser() 递增，邀请人数展示因此不应与奖励额度挂钩。

// CountInvitedUsers 实时统计 inviter_id 等于 inviterId 的用户数（GORM 默认排除已软删除用户）。
func CountInvitedUsers(inviterId int) (int, error) {
	if inviterId <= 0 {
		return 0, nil
	}
	var count int64
	if err := DB.Model(&User{}).Where("inviter_id = ?", inviterId).Count(&count).Error; err != nil {
		return 0, err
	}
	return int(count), nil
}

// FillInvitedUserCount 将 user.AffCount 覆盖为实时邀请人数，供单个用户详情展示使用。
func FillInvitedUserCount(user *User) error {
	if user == nil {
		return nil
	}
	count, err := CountInvitedUsers(user.Id)
	if err != nil {
		return err
	}
	user.AffCount = count
	return nil
}

// FillInvitedUserCounts 用一次分组查询批量回填一页用户的实时邀请人数，
// 避免列表逐行 COUNT 造成 N+1 查询。
func FillInvitedUserCounts(users []*User) error {
	ids := make([]int, 0, len(users))
	seen := make(map[int]struct{}, len(users))
	for _, user := range users {
		if user == nil {
			continue
		}
		if _, ok := seen[user.Id]; ok {
			continue
		}
		seen[user.Id] = struct{}{}
		ids = append(ids, user.Id)
	}
	if len(ids) == 0 {
		return nil
	}
	type inviteCountRow struct {
		InviterId    int
		InvitedCount int
	}
	var rows []inviteCountRow
	if err := DB.Model(&User{}).
		Select("inviter_id, COUNT(*) AS invited_count").
		Where("inviter_id IN ?", ids).
		Group("inviter_id").
		Scan(&rows).Error; err != nil {
		return err
	}
	counts := make(map[int]int, len(rows))
	for _, row := range rows {
		counts[row.InviterId] = row.InvitedCount
	}
	for _, user := range users {
		if user != nil {
			user.AffCount = counts[user.Id]
		}
	}
	return nil
}
