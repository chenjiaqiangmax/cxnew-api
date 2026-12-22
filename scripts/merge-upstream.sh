#!/usr/bin/env bash
# 把上游 new-api 的 main 合并进本地 dev，并跑二开验证；不会自动推送。
#
# 用法：
#   bash scripts/merge-upstream.sh            # fetch → 检查 → 确认 → merge → 验证
#   bash scripts/merge-upstream.sh --yes      # 跳过确认
#   bash scripts/merge-upstream.sh --no-fetch # 不重新 fetch，直接用已有 upstream/main
#   bash scripts/merge-upstream.sh --no-verify # 合并后不跑验证
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ASSUME_YES=0
DO_FETCH=1
DO_VERIFY=1
for arg in "$@"; do
  case "$arg" in
    --yes|-y) ASSUME_YES=1 ;;
    --no-fetch) DO_FETCH=0 ;;
    --no-verify) DO_VERIFY=0 ;;
    -h|--help)
      sed -n '2,9p' "$0"
      exit 0
      ;;
    *)
      echo "未知参数：${arg}（--help 查看用法）" >&2
      exit 2
      ;;
  esac
done

branch="$(git branch --show-current)"
if [ "$branch" != "dev" ]; then
  echo "当前分支是 ${branch}，请先 git switch dev 再运行本脚本" >&2
  exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "工作区有未提交的改动，请先提交或 stash 后再合并上游" >&2
  git status --short
  exit 1
fi

if [ "$DO_FETCH" = "1" ]; then
  echo "== 拉取上游 upstream/main"
  git fetch upstream main --tags
fi

new_count="$(git rev-list --count HEAD..upstream/main)"
if [ "$new_count" = "0" ]; then
  echo "== 上游没有新的提交（upstream/main 已在 HEAD 中），无需合并"
  exit 0
fi

echo "== 上游有 $new_count 个新提交"
git log --oneline HEAD..upstream/main | head -30
echo "== 改动范围（与当前 dev 的差异）"
git diff --stat HEAD...upstream/main | tail -20

if [ "$ASSUME_YES" != "1" ]; then
  printf '%s' "确认合并 upstream/main 到 $branch 吗？[y/N] "
  read -r answer
  case "$answer" in
    y|Y|yes|YES) ;;
    *)
      echo "已取消，未做任何更改"
      exit 0
      ;;
  esac
fi

echo "== 合并 upstream/main 到 $branch"
if ! git merge --no-edit -m "Merge upstream/main into $branch

Co-authored-by: Mr. Day One <noreply@mrday.one>" upstream/main; then
  echo "" >&2
  echo "合并存在冲突。请手工解决后执行：" >&2
  echo "  git add <已解决的文件> && git commit" >&2
  echo "  bash scripts/verify-fork.sh" >&2
  exit 1
fi

if [ "$DO_VERIFY" = "1" ]; then
  echo "== 运行二开验证"
  bash scripts/verify-fork.sh
fi

echo ""
echo "== 合并完成，尚未推送。确认无误后执行："
echo "  git push origin $branch"
echo "如需把 $branch 同步到 main："
echo "  git switch main && git merge --ff-only $branch && git push origin main && git switch $branch"
