# OmniStream 发版手册

本文档仅面向仓库管理员。

仅安装与使用请看仓库根目录的 [README.md](../README.md)；开发指南见 [development_guide.md](development_guide.md)。

## 1. 总览

发版分两段：**本地** 用 `cargo release` 同时 bump 版本号 + 打 tag + 推送；**CI** 监听 `v*` tag，自动编译三个平台二进制、创建 GitHub Release、并发布到 crates.io 和 PyPI。

```
本地: cargo release patch --execute
        │   bump Cargo.toml + Cargo.lock，归档 CHANGELOG.md
        │   commit "release: 0.1.1"
        │   tag v0.1.1
        └─→ git push (branch + tag)
                            │
GitHub Actions ←────────────┘
  ├─ frontend       (pnpm build)
  ├─ backend (×3)   (三个平台的二进制)
  ├─ macos-wheels   (与 backend 并行，依次构建 3 个 wheel 并验证)
  ├─ wheels (×4)    (Linux GNU 3 个、musl 1 个，随后执行 verify-wheels)
  ├─ release        (GitHub Release + tarball + sha256)
  ├─ publish        (cargo publish → crates.io)
  └─ publish-pypi-plugins (×2) → publish-pypi (核心包)
```

PyPI 版本号自动跟 `Cargo.toml` 一致 —— `pyproject.toml` 里 `dynamic = ["version"]`
让 maturin 直接读 `Cargo.toml`，所以发版动作只有 `cargo release`，不需要单独
维护 Python 端版本。

## 2. 一次性准备

### 2.1 安装 cargo-release

```bash
cargo install cargo-release
```

### 2.2 准备 crates.io token（仓库管理员一次性）

1. 在 <https://crates.io/settings/tokens> 创建 token，scope 勾选 `publish-update`（首次发布额外勾 `publish-new`），crate 限定为 `omni-stream`。
2. GitHub 仓库 → **Settings → Secrets and variables → Actions → New repository secret**：
   - Name: `CARGO_REGISTRY_TOKEN`
   - Value: 上一步生成的 token

token 只在第一次配置和需要轮换时操作，日常发版无需关心。

### 2.3 准备 PyPI Trusted Publisher（仓库管理员一次性）

三个包共用仓库和工作流，通过不同的 GitHub Environment 区分发布身份。PyPI 不允许两条待生效授权使用完全相同的配置。只改项目名会触发重复注册错误。

| PyPI Project Name | Environment name |
| --- | --- |
| `omni-stream` | `pypi` |
| `omni-stream-plugin-duckdb` | `pypi-duckdb` |
| `omni-stream-plugin-lance` | `pypi-lance` |

1. 在 GitHub 仓库的 **Settings → Environments** 确认上表中的环境。建议事先创建并限制为发布标签，按需开启人工审批。GitHub 也会在首次引用时自动创建缺失的环境，但默认没有保护规则。
2. 已有项目可从 PyPI 的 **Your projects → Manage → Publishing** 检查授权。保留主包现有的 `pypi` 授权。
3. 对尚未发布的插件，登录 [PyPI Publishing](https://pypi.org/manage/account/publishing/)，在 **Add a new pending publisher → GitHub** 中逐个填写上表的项目和环境。公共字段为 **Owner** `maoXyzt`、**Repository name** `omni-stream`、**Workflow name** `build.yml`。若曾误用主包环境，只移除对应插件的错误待生效授权并按上表重建。
4. 在打 tag 前确认两条插件授权都在列表中。首次成功发布后，[待生效授权](https://docs.pypi.org/trusted-publishers/creating-a-project-through-oidc/)自动转为正式授权。配置本身不保留包名。无需手动上传或创建长期 PyPI token。

两个插件各自只上传本项目的 wheel。主包的 extras 精确依赖同版本插件，因此两个插件都发布成功后，CI 才上传主包。PR 的离线安装测试不验证 PyPI 授权。

## 3. 发版流程

### 3.1 检查候选版本

发布标签会触发[依赖安全检查](development_guide.md#依赖安全检查)。检查未通过时，GitHub Release、crates.io 和 PyPI 都不会发布。注册表暂时不可用时可重跑失败任务。修复漏洞需要改动锁文件时，合入修复后使用新版本号和新标签。

按[发版前检查清单](release_checklist.md)核对发布范围与版本、更新日志和升级影响。可直接请 agent 执行 `$release-readiness`。发版前确保本次用户可见的改动已写入 [CHANGELOG.md](../CHANGELOG.md) 的 `## [Unreleased]` 下并合入 `main`。按需使用 `### 新增`、`### 修复`、`### 升级提示` 等小标题，每条用 `- ` 开头。

从干净的工作区执行：

```bash
git switch main
git pull --ff-only
```

`cargo release` 会在 `Unreleased` 下插入版本号和日期，原有条目自动归入本次版本。标签构建从对应版本段读取 GitHub Release 正文。若找不到该版本或没有条目，发布流程会停止。

### 3.2 干跑确认

不带 `--execute` 是 dry-run，会打印将要执行的所有动作但不真改：

```bash
cargo release patch          # 0.1.0 → 0.1.1
cargo release minor          # 0.1.0 → 0.2.0
cargo release 0.5.0          # 指定版本
```

确认输出包含：

- `Cargo.toml` 与 `Cargo.lock` 的 `version` 改写，以及 `CHANGELOG.md` 中对应版本的标题
- commit message: `release: <new-version>`
- tag: `v<new-version>`
- push to `origin`

### 3.3 真正执行

```bash
cargo release patch --execute
```

执行后 `cargo-release` 会自动：

1. 改写 `Cargo.toml` + `Cargo.lock` 的 `version` 并归档 `CHANGELOG.md`
2. `git commit -m "release: <new-version>"`
3. `git tag -a v<new-version> -m "release <new-version>"`
4. `git push` + `git push --tags`

### 3.4 等 CI 跑完

1. <https://github.com/maoXyzt/omni-stream/actions> 观察 `build` workflow
2. 顺序：`frontend` → `backend (×3)` / `macos-wheels` / `wheels (×4)` → `release`、`publish` 和 PyPI 发布链并行。PyPI 先发布两个插件，最后发布主包
3. 全绿后：
   - GitHub Releases 出现 `v<new-version>`，挂着 3 份压缩包 + `.sha256`
   - <https://crates.io/crates/omni-stream> 出现新版本
   - <https://pypi.org/project/omni-stream/> 出现新版本，挂着 3 份 wheel（manylinux / musllinux / macosx_arm64），两个插件项目各有同版本的 2 份 wheel（manylinux / macosx_arm64）

### 3.5 macOS 运行器容量不足

推送 `v*` 标签后，如果标签和发布说明校验通过，且首次构建的异常仅限于 macOS 二进制或 wheel 任务未获得运行器（也可能两者都未获得），[自动重试工作流](../.github/workflows/retry-macos.yml) 会逐一核对 GitHub 的分配失败记录，自动重跑失败任务及依赖它的后续任务一次。此时所有发布任务都还没有启动。

先查看原 `build` 的 **Attempt 2**。如果再次遇到容量不足，等容量恢复后选择 **Re-run failed jobs**。编译或测试失败、主动取消整个工作流以及普通分支构建均不触发自动重试。

## 4. 防呆机制

发错版本的途径基本都被堵住：

| 风险 | 防御 |
|---|---|
| `Cargo.toml` 版本和 tag 不一致 | `cargo release` 同一动作产出两者；CI `publish` / `publish-pypi-plugins` 都依赖 `verify-tag` job 再校验一次 tag↔manifest |
| 本地误跑 `cargo publish` | `Cargo.toml` 的 `publish = false` 让 `cargo release` 跳过本地发布；只有 CI 用 `secrets.CARGO_REGISTRY_TOKEN` 推 |
| 平台编译挂掉但已发包 | 所有发布任务都等待 `backend` 和 `macos-wheels` 成功。GitHub Release 和 PyPI 发布还会等待 Linux 的 `verify-wheels` 成功 |
| `frontend/dist/` 漏更新 | 每个 backend / wheels / publish job 都从 `frontend` job 上传的 artifact 拉 dist，工作流内自洽 |
| PR 引入 metadata 回归 | 涉及打包的 PR 执行 `cargo publish --dry-run` 并构建、验证 Linux GNU 主包和两个插件的 wheel。发版前可手动运行 `build` 验证三平台，不会发布。详见[构建矩阵](development_guide.md#ci-自动构建buildyml) |
| PyPI 长期 token 泄漏 | PyPI 走 OIDC Trusted Publisher，没有长期 token；GitHub OIDC 每次发版临时签发 |

## 5. 故障排查

### `cargo release` 报 `branch 'dev' is not whitelisted`

发版分支不在 `allow-branch` 里。先将待发布的变更合入 `main`，按 §3.1 同步本地分支。

### CI `publish` job 报 `crate version is already uploaded`

同一 `version` 在 crates.io 上已存在。crates.io 不允许覆盖，必须 bump 一个新版本号重发。本次的 `v<x.y.z>` tag 也建议 `git tag -d v<x.y.z> && git push --delete origin v<x.y.z>` 删掉，避免 GitHub Release 卡在半成品状态。

### CI `verify-tag` 报 `Missing release notes`

检查标签对应提交的 `CHANGELOG.md`。版本标题应为 `## [X.Y.Z] - YYYY-MM-DD`，紧随其后的版本段中应有至少一条以 `- ` 开头的说明。仅修改 `main` 后重跑旧标签的工作流不会改变该标签的内容。

### CI `verify-tag` 报版本不匹配

tag 名和 `Cargo.toml` 的 `version` 对不上。一般是手动 `git tag` 而绕过了 `cargo release` 导致。删 tag 重来：

```bash
git tag -d v<wrong>
git push --delete origin v<wrong>
cargo release <correct> --execute
```

### CI `publish` 报 `frontend/dist/ does not exist`

`frontend` artifact 过期或 backend job 失败导致 publish 跳过下载。重跑 workflow 即可——`frontend` job 会重新生成 dist。

### crates.io 上能看到包但 docs.rs 一直在排队

正常现象，docs.rs 构建队列经常 30 分钟以上。如果超过几小时仍未出，去 <https://docs.rs/crate/omni-stream/latest/builds> 查具体日志（一般是 `frontend/dist/` 漏在 tarball 里导致 `rust-embed` 编译失败）。

### PyPI 发布报 `invalid-publisher` / 401

按 §2.3 核对失败项目的 environment、工作流文件名、仓库所有者和仓库名。修正后在 GitHub Actions 选择 **Re-run failed jobs**，避免重复上传已经成功发布的插件。

### PyPI 发布报 `File already exists`

同一版本的 wheel 已经在 PyPI 上。PyPI 和 crates.io 一样不允许覆盖。bump 一个
新版本号重发；删 tag、删 GitHub Release 同 §6。

## 6. 撤回已发版本

crates.io 不允许删除版本，只能 `yank`（标记为不推荐使用，新项目无法添加这个版本作依赖，已锁定的项目仍可下载）：

```bash
cargo yank --version 0.1.1
cargo yank --version 0.1.1 --undo   # 反悔
```

PyPI 同样不允许删除版本（即使删了，同版本号也无法再上传）；只能在 PyPI 网页
后台手动 yank（点版本 → "Yank release"）。yank 后 `pip install` 不会装它，
但已 pin 住的项目继续可用。

GitHub Release 可以直接在网页删除；git tag 用 `git push --delete origin v0.1.1` 移除。
