---
name: release-readiness
description: 检查 OmniStream 是否可以发版，核对上次正式版本以来的变更、CHANGELOG、升级影响和已有 CI 结果。用于发版前检查、准备发布说明或评估候选版本。
---

从仓库根目录执行，以 [发版清单](../../../docs/release_checklist.md) 为准。默认只读。用户明确要求补写时才编辑 [CHANGELOG.md](../../../CHANGELOG.md) 的 Unreleased 部分。检查本身不授权提交、打标签、推送或发布。

1. 确认候选提交。优先使用用户指定的 ref，否则检查最新的 `origin/main`。可用 `git fetch origin main --tags` 更新引用。用 `git status --short --branch` 区分工作区与候选提交，不切换分支。无法更新时标明使用的本地快照。
2. 用 `git tag --merged <ref> --sort=-version:refname` 找到最高的正式版 `vX.Y.Z`，跳过预发布标签。用 `git log --first-parent --oneline <tag>..<ref>` 列出合并记录，包括没有 feat/fix 前缀的标题。必要时查看相关 diff。确认没有待发布改动时直接说明。
3. 用 `git show <ref>:CHANGELOG.md` 核对未发布条目。逐项比对用户能感知的变化，内部维护项可略过。检查影响旧配置、分享链接、权限、插件或外网请求的变化是否写明升级影响。列出遗漏的建议文案，避免把未合并的改动算进本次发布。若用户指定版本，检查版本递增且标签未占用，否则结合变更建议版本并说明理由。
4. 通过 GitHub 或 `gh run list --workflow build.yml --commit <完整 SHA> --json headSha,status,conclusion,url` 查已有结果。纯文档提交可能跳过构建，仅在确认差异符合工作流的跳过条件时引用此前对应构建并注明 SHA。查不到、运行中或无法访问时标为待确认。不触发 CI，不在本地重跑 CI 项目。

简短报告「可发版 / 待确认 / 暂缓」、基线标签与候选 SHA、版本建议、CI 链接以及需要处理的问题。明确区分已验证的缺陷和缺少的证据。无需逐条复述通过的 CI 任务。
