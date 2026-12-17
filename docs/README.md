# 文档索引

DSH Plugin Dev 的文档只讲**插件研发通用机制**：宿主如何发现/加载插件、服务端与浏览器半侧各写什么、怎么测、怎么在真实 Desktop 里调、怎么发布。

| 文档 | 内容 |
|---|---|
| [01-architecture.md](01-architecture.md) | 双包分工、安装与启动链路、命令桥取数、配置与热更新、生命周期与降级 |
| [02-host-seams.md](02-host-seams.md) | 宿主接缝登记表（基于 `dsh@0.2.2-rc.5`，2026-12-17 核对），含锚点与升级复核清单 |
| [03-client-panel.md](03-client-panel.md) | 设置面板槽位契约、lazy-CJS 约束、命令桥、会话候选重试、主题令牌 |
| [04-testing-debugging.md](04-testing-debugging.md) | 测试层级、本地打包与 profile 安装、CDP 调试、常见故障排查 |
| [05-publishing.md](05-publishing.md) | 发布前检查、tag / GitHub Release / 可选 npm 发布、验证与回滚 |

## 约定

- **事实锚点**：宿主行为都写明核对版本与日期；rc 线变化快，升级宿主后先更新 [02-host-seams.md](02-host-seams.md)。
- **不写入业务逻辑**：模板与文档只使用 `plugin-demo` 示例概念（问候语、展示模式、时间戳）。
- **不含本机信息**：文档与脚本使用 `~/.dsh`、`<profile>`、`/path/to/...` 等占位写法，不提交本机绝对路径、密钥或真实会话 ID。
- **图用 ASCII**：流程与注册链路用文本图表达，便于在任何 Markdown 渲染器中阅读。

## 推荐阅读顺序

1. 先看根目录 [README.md](../README.md) 跑通 `sh scripts/precommit.sh`。
2. [01-architecture.md](01-architecture.md) 建立整体链路。
3. 写服务端前看 [02-host-seams.md](02-host-seams.md)；写 UI 前看 [03-client-panel.md](03-client-panel.md)。
4. 要装进本机 Desktop 或排查问题时看 [04-testing-debugging.md](04-testing-debugging.md)。
5. 准备发版时看 [05-publishing.md](05-publishing.md)。
