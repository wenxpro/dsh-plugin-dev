# DSH 插件模板（plugin-demo）

最小可运行的 DeepSeek Harness 插件双包模板：

- `packages/dsh-plugin-demo`：服务端插件（Schemastery `Config`、`/plugindemo` 命令、`cordis.patch.yml`）
- `packages/dsh-plugin-demo-client`：浏览器设置面板（lazy-CJS bundle、`settings.section` + `settings.section.icon`、命令桥取数）

## 复制后替换

| 占位符 | 含义 |
|---|---|
| `@example/dsh-plugin-demo-client` | 客户端包名（先替换它，避免被服务端包名前缀误伤） |
| `@example/dsh-plugin-demo` | 服务端包名 |
| `plugin-demo` | 设置分区 id / patch 行 id / 客户端命名空间 `plugin-demo-client` / 契约 `plugin-demo/1` |
| `plugindemo` | 斜杠命令名（注册时不带 `/`，调用时为 `/plugindemo`） |
| `dpd-` | 面板 CSS 类前缀（可统一改成自己的前缀） |

还要替换 `description`、`repository` / `homepage` / `bugs`、`icon.svg`，并按需调整 `engines.dsh` 与 `files`。

## 本地验证

```sh
cd packages/dsh-plugin-demo
npm install --no-audit --no-fund
node --test
cd ../..
node dsh-plugin-demo-client/test/client.test.mjs
```

仓库根目录的通用脚本可直接校验模板（或传入自己的 `packages/` 根目录）：

```sh
node scripts/validate-plugin-packages.mjs template
node scripts/smoke-clean-install.mjs template
sh scripts/precommit.sh
```

详细契约见仓库 [README.md](../README.md) 与 [docs/](../docs/README.md)。
