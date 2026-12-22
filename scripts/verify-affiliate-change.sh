#!/usr/bin/env bash
# 旧入口：已由 scripts/verify-fork.sh 取代（覆盖全部二开功能并修复了跳过前端重建的问题）。
# 保留这个路径，兼容旧用法与文档引用；行为与新脚本完全一致。
set -euo pipefail
exec bash "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/verify-fork.sh" "$@"
