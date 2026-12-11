#!/usr/bin/env bash
set -euo pipefail

HUB="${SKILL_HUB:-$HOME/Desktop/skill_hub/skills}"
TARGETS=(
  "$HOME/.codex/skills"     # Codex
  "$HOME/.dsh/skills"       # DSH 用户级 skill 根（所有项目生效）
  "$HOME/.claude/skills"    # Claude Code
  # "$HOME/.agents/skills"  # 可选：跨平台通用约定，DSH 也扫描
)
DRY_RUN=0
[ "${1:-}" = "--dry-run" ] && DRY_RUN=1

mkdir -p "$HUB"

# 1) 把平台目录里的真实 skill 目录迁入 hub（.system 不动）
for target in "${TARGETS[@]}"; do
  [ -d "$target" ] || continue
  for entry in "$target"/*; do
    [ -e "$entry" ] || continue
    name=$(basename "$entry")
    [ "$name" = ".system" ] && continue
    [ -L "$entry" ] && continue
    [ -f "$entry/SKILL.md" ] || continue
    if [ -e "$HUB/$name" ]; then
      echo "conflict: $HUB/$name exists; left $entry untouched"
      continue
    fi
    echo "move  $entry -> $HUB/$name"
    [ "$DRY_RUN" -eq 1 ] || mv "$entry" "$HUB/$name"
  done
done

# 2) 为 hub 中每个 skill 在每个平台根目录建立/更新符号链接
for skill in "$HUB"/*/; do
  [ -d "$skill" ] || continue
  name=$(basename "$skill")
  [ -f "$skill/SKILL.md" ] || continue
  for target in "${TARGETS[@]}"; do
    mkdir -p "$target"
    dest="$target/$name"
    if [ -e "$dest" ] && [ ! -L "$dest" ]; then
      echo "skip  $dest is a real directory"
      continue
    fi
    echo "link  $dest -> ${skill%/}"
    [ "$DRY_RUN" -eq 1 ] || ln -sfn "${skill%/}" "$dest"
  done
done