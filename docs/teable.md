# Teable 历史调研

Luma 已选定 VTable 1.26.9。下文仅记录此前的隔离实验，当前项目无需安装 Teable 或应用补丁。

## 当时的候选方案

Web 工程已固定 React 与 React DOM 18.3.1，类型包跟随 18。推荐锁定 @teable/sdk 和 @teable/core 1.10.0，使用 pnpm patch 修复 Grid 入口。当前应用仍运行原型，以下实验在独立目录完成。

## 已验证的路径

1. [SDK 发布包](https://registry.npmjs.org/@teable/sdk/1.10.0) 声明 React 18，公开根入口与 ui.config。根入口可导出 Grid，但 Vite 会解析到不存在的 @teable/openapi/src/record/button-click。只增加 Grid 子路径仍会从触屏检测加载全部 hooks。
2. 在 SDK 的 exports 增加 ./grid，映射到 dist/components/grid/index.js 及同名 .d.ts。把 InfiniteScroller 的 ../../hooks 引用收窄到 ../../hooks/use-is-touch-device。保留原始 Grid 源文件的其余逻辑。pnpm 记录两处补丁，升级时重新核验。
3. Vite 7.3.8 用 vite-plugin-node-polyfills 0.28.0 提供 assert、util、process 和 buffer，开启 transformMixedEsModules 处理 react-hammerjs。补齐所需布局工具类。正式接入时检查 Tailwind 对第三方包的扫描范围。
4. Chromium 在开发服务器和生产构建上均绘制了表格，双击文本单元格，插入中文并按 Enter 后收到了 onCellEdited 的行列和值。生产实验入口约 1.57 MB，gzip 约 440 KB，包含 React 和依赖。应按需加载，不能直接视为 Luma 的增量大小。
5. [Core 发布包](https://registry.npmjs.org/@teable/core/1.10.0) 在 Node 里可计算简单公式。多选的 repair 按选项名称匹配。Luma 的稳定选项 ID 应通过转换层映射，覆盖改名、删除和重放。Worker 运行与复杂公式尚未验证。

## 维护和验收

- UI 只使用 Luma 适配层。Grid 负责坐标、绘制、选区和交互，应用负责字段转换、批量事务、历史和持久化。表格组件按需加载，不向笔记编辑器引入 SDK。
- 测试仍需覆盖输入法组合事件、冻结列、粘贴、撤销重做、深色主题和重载。安装时 react-hammerjs 的 React 范围及 Glide 的 marked 范围仍有警告。
- 若未来修改渲染器或输入交互导致补丁难审查，考虑仅维护 Grid 子集，独立记录来源、校验值、许可证和上游差异。两个 1.10.0 发布包内均带 MIT LICENSE。参见 [Teable 许可范围](https://github.com/teableio/teable/blob/develop/LICENSE)。
