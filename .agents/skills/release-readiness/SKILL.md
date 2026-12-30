---
name: release-readiness
description: 检查 OmniStream 是否可以发版，核对发布范围、版本号、CHANGELOG 和升级影响。用于发版前检查或准备发布说明。
---

按[发版清单](../../../docs/release_checklist.md)做三项检查。默认信任已有 CI，不查询、触发或等待 CI，也不在本地重复编译、测试、静态检查和打包。无需提供 CI 链接或因缺少 CI 状态而暂缓发版。

1. **范围和版本**。检查用户指定的 ref，默认用 `origin/main`。可用 `git fetch origin main --tags` 更新引用，无法更新时注明本地快照。用 `git tag --merged <ref> --sort=-version:refname` 找到最高的正式版 `vX.Y.Z`，查看 `git log --first-parent --oneline <tag>..<ref>`。没有新提交时直接说明。确认目标版本递增且标签可用，未指定时给出建议。
2. **更新日志**。用 `git show <ref>:CHANGELOG.md` 对照合并记录和必要的差异，核对 Unreleased 中用户可见的变化，包括没有 feat/fix 前缀的提交。内部维护项可略过。区分候选提交与未合并的本地修改。
3. **升级影响**。只看本次涉及的配置、权限、分享链接、插件或外部请求。若用户需要调整使用方式，确认说明写清具体操作。

简短报告结论、基线标签、候选 SHA、版本建议和待处理项。缺少条目时直接给出建议文案。默认只读，用户明确要求补写时才编辑 [CHANGELOG.md](../../../CHANGELOG.md)。检查本身不包含提交、打标签、推送或发布。
