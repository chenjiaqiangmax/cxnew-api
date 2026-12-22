#!/usr/bin/env bash
# 合并上游 new-api 新版本后，验证 cx-new-api 的所有二开功能仍然完整。
#
# 覆盖：邀请返利、发票模块、邀请人实时计数、QQ/微信群入口。
# 前端会无条件重建（web/dist 已被 gitignore，产物内嵌进 Go 二进制）。
#
# 用法：
#   bash scripts/verify-fork.sh                 # 完整验证
#   SKIP_FRONTEND_BUILD=1 bash scripts/verify-fork.sh  # 复用已有 web/dist（仅本地调试）
#   BUN=/path/to/bun bash scripts/verify-fork.sh       # bun 不在 PATH 时指定
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
export GOWORK=off

echo "== 冲突标记检查"
if git grep -nE '^(<<<<<<<|=======|>>>>>>>)' -- . ':!*.md' ':!*.json' ':!bun.lock' | head -20 | grep -q .; then
  echo "存在未解决的冲突标记，请先处理" >&2
  exit 1
fi
echo "ok"

echo "== 二开关键文件存在性"
for f in \
  model/affiliate.go controller/user_affiliate.go model/affiliate_test.go \
  model/invoice.go controller/invoice.go service/invoice_notify.go router/invoice-router.go \
  setting/system_setting/invoice_setting.go controller/invoice_test.go \
  model/user_invited_count.go controller/user_invited_count.go \
  controller/user_invited_count_test.go model/user_invited_count_test.go \
  setting/system_setting/community_group.go controller/community_group.go controller/community_group_test.go \
  web/src/features/wallet/hooks/use-affiliate-transfers.ts \
  web/src/features/wallet/components/dialogs/affiliate-transfers-dialog.tsx \
  web/src/features/invoices/__tests__/invoice-form.test.ts \
  web/src/routes/_authenticated/invoices/index.tsx \
  web/src/routes/_authenticated/invoice-management/index.tsx \
  web/src/features/system-settings/site/community-groups-section.tsx \
  web/src/lib/community-groups.ts; do
  [ -f "$f" ] || { echo "缺少 $f" >&2; exit 1; }
done
echo "ok"

echo "== 官方文件接入点检查"
grep -q "AffQuotaTransfer{}" model/main.go || { echo "model/main.go 缺少 AffQuotaTransfer 迁移" >&2; exit 1; }
grep -q "InvoiceTitle{}" model/main.go || { echo "model/main.go 缺少 InvoiceTitle 迁移" >&2; exit 1; }
grep -q "aff_transfer_all" router/api-router.go || { echo "router/api-router.go 缺少 aff_transfer_all 路由" >&2; exit 1; }
grep -q "aff_transfers" router/api-router.go || { echo "router/api-router.go 缺少 aff_transfers 路由" >&2; exit 1; }
grep -q "registerInvoiceRoutes" router/api-router.go || { echo "router/api-router.go 缺少发票路由注册" >&2; exit 1; }
grep -q "user/invoices" middleware/access_token_routes.go || { echo "middleware/access_token_routes.go 缺少发票路由 scope" >&2; exit 1; }
grep -q "POST /api/user/aff_transfer_all" middleware/access_token_routes.go || { echo "middleware/access_token_routes.go 缺少 aff_transfer_all scope" >&2; exit 1; }
grep -q "ValidateInvoiceSettingOption" model/option.go || { echo "model/option.go 缺少发票配置校验" >&2; exit 1; }
grep -q "MsgInvoiceIssuedSubject" i18n/keys.go || { echo "i18n/keys.go 缺少发票邮件文案 key" >&2; exit 1; }
grep -q "InviteRechargeRebateRatio" setting/operation_setting/quota_setting.go || { echo "quota_setting.go 缺少返利比例字段" >&2; exit 1; }
grep -q "quota_setting.invite_recharge_rebate_ratio" controller/option.go || { echo "controller/option.go 缺少合规判断分支" >&2; exit 1; }
echo "ok"

echo "== 前端语言包 key 集合一致性（7 份）"
python3 - <<'PY'
import json, sys
langs = ['en', 'zh', 'zh-TW', 'fr', 'ru', 'ja', 'vi']
key_sets = {}
for lang in langs:
    with open(f'web/src/i18n/locales/{lang}.json', encoding='utf-8') as fh:
        key_sets[lang] = set(json.load(fh)['translation'].keys())
base = key_sets['en']
bad = False
for lang in langs:
    if key_sets[lang] != base:
        missing = sorted(base - key_sets[lang])[:10]
        extra = sorted(key_sets[lang] - base)[:10]
        print(f'{lang} 与 en 不一致：缺 {missing}，多 {extra}', file=sys.stderr)
        bad = True
if bad:
    sys.exit(1)
print(f'{len(base)} keys, 7 份一致')
PY

echo "== 前端构建（无条件重建，产物会被内嵌进 Go 二进制）"
BUN_BIN="${BUN:-$(command -v bun || true)}"
if [ "${SKIP_FRONTEND_BUILD:-0}" = "1" ] && [ -d web/dist ]; then
  echo "SKIP_FRONTEND_BUILD=1 且 web/dist 存在，跳过重建"
else
  if [ -z "$BUN_BIN" ]; then
    echo "找不到 bun，请设置 BUN=/path/to/bun 或把 bun 加入 PATH" >&2
    exit 1
  fi
  if [ ! -d web/node_modules ]; then
    (cd web && "$BUN_BIN" install --frozen-lockfile)
  fi
  (cd web && "$BUN_BIN" run build)
fi
if [ -z "$BUN_BIN" ]; then
  echo "找不到 bun，请设置 BUN=/path/to/bun 或把 bun 加入 PATH" >&2
  exit 1
fi

echo "== 后端构建与测试"
VERIFY_BIN="$(mktemp "${TMPDIR:-/tmp}/cxnewapi-verify-bin.XXXXXX")"
trap 'rm -f "$VERIFY_BIN"' EXIT
go build -o "$VERIFY_BIN" .
go test ./model -run 'TestAffiliate|TestInviteRechargeRebate|TestCountInvitedUsers|TestFillInvitedUserCounts|TestInvitedCount'
go test ./controller -run 'TestInvoice|TestUpdateOptionInviteRechargeRebateRatio|TestCommunityGroup|TestGetWeChatGroupQRCode|TestInvitedCount'
go test ./router ./i18n

echo "== 前端类型检查与测试"
(cd web && "$BUN_BIN" check -b && "$BUN_BIN" run test \
  src/features/invoices/__tests__ \
  src/features/wallet/__tests__ \
  src/features/system-settings/general/__tests__/pre-consume-settings.test.tsx \
  src/features/system-settings/site/__tests__/community-groups-section.test.tsx \
  src/lib/__tests__/community-groups.test.ts \
  src/components/layout/components/__tests__/community-group-entries.test.tsx)

echo "== 全部验证通过"
