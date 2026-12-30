# 收集箱

从侧栏进入 `#/collect`，旧地址 `#/daily` 也可用。收集链接、文字、图片，按收藏夹或星标查找。视频以链接保存。转为笔记时可新建或追加到已有可编辑笔记，并选择是否同时归档原条目。移到收集箱的回收站后可恢复。历史日记保留在笔记目录，原任务块仍可勾选。

## HTTP 与 MCP

HTTP 使用 POST /api/v1/操作名，MCP 使用同名工具。两者按工作区授权。

- create_note 传 title、text、mutationId 和 collection。collection 包含 capturedAt（UTC ISO 时间）、source（Pocket 或 Luma）、folder（最多 80 字符）、memo（最多 5000 字符）和布尔值 starred、archived、trashed。普通笔记省略 collection。图片使用 upload_attachment 单独上传。
- list_resources 列出摘要，按 collection 筛选后以 capturedAt 倒序展示。read_resource 按 id 读取原文，download_attachment 读取附件。
- update_resource 传 id、expectedRevision、mutationId 与完整的新 collection，对原条目做整理、归档、星标或回收。修改前读取当前版本，冲突后重新读取。回收状态不删除资源。
- 写操作需要编辑权限。转存可用 create_note 新建或 insert_block 追加，再更新原条目。跨请求操作须逐步确认成功，每次写入独立使用固定的重试标识。

使用笔记格式存储独立的收集条目，复用工作区同步和附件存储，普通目录排除收集条目。旧日记接口保留供历史数据及旧客户端使用。

## 查看和复制

列表可直接复制链接或纯文本。详情分别显示正文、链接和备注，多条链接可单独打开、复制或全部复制。复制菜单提供原链接、正文、全部、Markdown 和纯净链接。纯净链接只去除已知追踪参数，检测到签名或令牌时保留原地址。复制全部保留原始分享文字和链接，不附加个人备注。详情可放大和下载图片。

编辑可修改标题、正文、链接、备注、标签和收藏夹。首次修改正文时保留原始分享内容，旧记录从首次修改前开始保留。纯文本编辑保留原有附件，遇到无法无损转换的富文本时拒绝改写。云端保存检查版本，若出现冲突请重新打开记录。
