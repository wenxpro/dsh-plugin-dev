# 05 · 打包与发布

## 1. 发布前检查

### 1.1 两个包同版本

- 服务端包与客户端包共享同一个版本号（例如都从 `0.1.0` 开始），Git tag 使用 `v<version>`。
- 版本号在以下文件里同步：
  - `packages/<server>/package.json` 的 `version`
  - `packages/<client>/package.json` 的 `version`
  - 两包 `package.json` 中指向彼此的依赖/说明（若有）

本地校验：

```sh
node scripts/check-release-version.mjs v0.1.0
# 自己的仓库：node scripts/check-release-version.mjs v0.1.0 /path/to/repo
```

### 1.2 元数据清单

服务端包：

- [ ] `name` 是带 scope 的正式包名，`private` 不为 `true`
- [ ] `version` 与 tag 一致
- [ ] `license`、`description`、`repository` / `homepage` / `bugs` 已替换为真实信息
- [ ] `engines.dsh` 覆盖实际验证过的宿主范围
- [ ] `exports` 入口正确，`type: "module"`
- [ ] `dsh.bundle.patch` 指向存在的 `cordis.patch.yml`，内容同时引用服务端与客户端包名
- [ ] `files` 白名单包含入口目录、patch、`icon.svg` 与所有运行时资源
- [ ] `dependencies` / `peerDependencies` 完整（模板需要 `@deepseek-ai/schemastery`）
- [ ] `icon` 字段指向存在的图标文件，图标本身无外部引用

客户端包：

- [ ] 包名、版本、元数据同上（与 scope 一致）
- [ ] `main` 指向 Node 半侧空壳，`exports["./client"]` 指向 `lib/client.js`
- [ ] `dsh.client.platform === "web"`，`dsh.client.inject` 声明所需客户端模块
- [ ] `lib/client.js` 中登记 `id` 等于客户端包名，`factory` 导出 `apply` / `inject`
- [ ] `files` 白名单包含 `lib`、`icon.svg`

### 1.3 发布卫生

- 不提交真实 API key、token、私钥或 `.env`；文档与示例不写本机绝对路径（`/Users/...`、`/home/...`、`/Volumes/...`）。
- 不把真实会话 ID、真实成本/账单数据或其他隐私写入包文件与测试夹具。
- 不把 `node_modules`、`*.tgz`、`.DS_Store` 带进 git。
- 模板占位符（`@example/dsh-plugin-demo`、`plugindemo`、`dpd-` 等）已全部替换。

工具会拦截常见的密钥与本机路径形状：

```sh
sh scripts/precommit.sh
node scripts/validate-plugin-packages.mjs template
node scripts/smoke-clean-install.mjs template
```

## 2. 手工打包与检查

```sh
mkdir -p dist
(cd template/packages/dsh-plugin-demo && npm pack --pack-destination ../../dist)
(cd template/packages/dsh-plugin-demo-client && npm pack --pack-destination ../../dist)
tar -tzf dist/example-dsh-plugin-demo-0.1.0.tgz
tar -tzf dist/example-dsh-plugin-demo-client-0.1.0.tgz
```

确认 tarball 里只有白名单文件（无测试、无 `node_modules`、无本机路径）。`scripts/smoke-clean-install.mjs` 会自动完成打包、解包、入口执行与卫生扫描。

## 3. GitHub Actions 流水线

### 3.1 `verify.yml`

触发：push 到 `main`、pull request、手动 `workflow_dispatch`。只读权限 `contents: read`。

步骤（Node 22）：

1. `npm ci` 安装模板服务端依赖
2. `validate-plugin-packages.mjs template`
3. 服务端 `node --test`
4. 客户端 `node test/client.test.mjs`
5. `smoke-clean-install.mjs template`

### 3.2 `release.yml`

触发：推送 `v*` tag，或手动 `workflow_dispatch`（手动触发只校验+打包 artifact，不创建 Release）。

- **verify**：与 `verify.yml` 相同，另在 `v*` tag 上跑 `check-release-version.mjs "$GITHUB_REF_NAME" template`；然后对 `template/packages/*` 中带 `dsh.bundle` 或 `dsh.client` 的包执行 `npm pack`，上传 artifact `npm-tarballs`。
- **github-release**（仅 tag）：下载 artifact，用 `softprops/action-gh-release@v2` 创建 Release、上传 `dist/*.tgz` 并生成 release notes。
- **npm-publish**（仅 tag）：若仓库配置了 `NPM_TOKEN` secret，则依次 `npm publish --access public --provenance=false` 两个包；未配置时打印提示并跳过，不影响 GitHub Release。

## 4. 发布步骤

1. 确认工作区干净、所有测试通过、版本号与文档已更新。
2. 提交并推送 `main`：

   ```sh
   git add -A
   git commit -m "feat: ..."
   git push origin main
   ```

3. 创建并推送 tag（annotated 或 lightweight 均可，CI 检查 tag 名是 `vX.Y.Z`）：

   ```sh
   git tag v0.1.0
   git push origin v0.1.0
   ```

4. 看 Actions 的 `release` 工作流完成；在仓库 Releases 页面确认附有两个 tarball。
5. 从 Release 下载 tarball，按 [04-testing-debugging.md §2](04-testing-debugging.md#2-本地安装到-dsh-profile) 装进测试 profile 做一次真实 Desktop 回归。
6. 如需发布 npm，在仓库 Secrets 配置 `NPM_TOKEN`（需有对应 scope 的 publish 权限），重新跑 tag 触发的 `release` 或手动重跑失败 job。

### 卸载/回滚发布

- GitHub Release 可删除对应 tag 与 release（谨慎：已下载的 tarball 不会消失）。
- npm 已发布版本不可覆盖，只能 `npm unpublish`（受 registry 策略限制）或发布新的 patch/fix 版本并在 README 标注。
- 安装侧回滚见 [04-testing-debugging.md §2 回滚](04-testing-debugging.md#回滚)。

## 5. 常见发布问题

| 现象 | 原因 | 处置 |
|---|---|---|
| `check-release-version.mjs` 报版本不一致 | 只改了服务端 `package.json`，或 tag 写成 `0.1.0` 以外的版本 | 两个包同版本提交后再打 tag |
| Release job 没有创建 Release | tag 不匹配 `v*`，或 `verify` 失败 | 看 workflow 运行记录；修正后重推 tag |
| npm job 跳过 | 未配置 `NPM_TOKEN` | 预期行为；用 GitHub Release 的 tarball 安装，或配置 token 后重跑 |
| `npm publish` 403/404 | 包名仍是 `@example/...`、scope 不属于 token 或包名已被占用 | 先替换为自有 scope 包名，确认 token 权限 |
| tarball 安装后缺文件 | `files` 白名单漏项 | 补全 `files` 并跑 `smoke-clean-install.mjs` 后重新发版 |
