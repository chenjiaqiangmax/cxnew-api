#!/usr/bin/env bash
# 把上游 new-api 新版本合并进来后，验证二开功能仍然完整。
# 用法：bash scripts/verify-affiliate-change.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "== 冲突标记检查"
if git grep -nE '^(<<<<<<<|=======|>>>>>>>)' -- ':!*.md' ':!*.json' | head -20 | grep -q .; then
  echo "存在未解决的冲突标记，请先处理" >&2
  exit 1
fi
echo "ok"

echo "== 关键文件存在性"
for f in model/affiliate.go controller/user_affiliate.go \
  model/affiliate_test.go web/src/features/wallet/hooks/use-affiliate-transfers.ts \
  web/src/features/wallet/components/dialogs/affiliate-transfers-dialog.tsx; do
  [ -f "$f" ] || { echo "缺少 $f" >&2; exit 1; }
done
grep -q "AffQuotaTransfer{}" model/main.go || { echo "model/main.go 缺少 AffQuotaTransfer 迁移" >&2; exit 1; }
grep -q "aff_transfer_all" router/api-router.go || { echo "router/api-router.go 缺少 aff_transfer_all 路由" >&2; exit 1; }
grep -q "aff_transfers" router/api-router.go || { echo "router/api-router.go 缺少 aff_transfers 路由" >&2; exit 1; }
grep -q "InviteRechargeRebateRatio" setting/operation_setting/quota_setting.go || { echo "quota_setting.go 缺少返利比例字段" >&2; exit 1; }
grep -q "quota_setting.invite_recharge_rebate_ratio" controller/option.go || { echo "controller/option.go 缺少合规判断分支" >&2; exit 1; }
echo "ok"

echo "== 前端构建（产物会被内嵌进 Go 二进制）"
if [ ! -d web/dist ]; then
  (cd web && bun run build)
fi

echo "== 后端构建与测试"
go build -o /tmp/cxnewapi-verify-bin .
go test ./model/ -run 'TestAffiliate|TestInviteRechargeRebate'
go test ./controller/ -run 'TestUpdateOptionInviteRechargeRebateRatio'

echo "== 前端类型检查与测试"
if [ ! -d web/node_modules ]; then
  (cd web && bun install --frozen-lockfile)
fi
(cd web && bun check -b && bun run test src/features/wallet/__tests__ src/features/system-settings/general/__tests__/pre-consume-settings.test.tsx)

echo "== 全部验证通过"
