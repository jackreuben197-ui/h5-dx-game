# 牌桌性能诊断

## DX 持久化日志

排查重启时，先看独立 H5 恢复的 `table.last` 和 `table.context`。按 `dx.mode`、`dx.special` 和 `dx.panels` 核对玩法、特效与弹窗。开局消息处理成功不能证明鱿鱼动画已播放。用 `dx.leave` 和 `table.depart` 核对退桌原因，用 `dx.link` 单独判断重连，结合 `page.view` 和 `dx.entry` 区分大厅可见、牌桌加载和尝试恢复在座房间。动画释放表示播放引用清理，不能说明系统已归还显存。

牌桌菜单不显示上传入口，MX 的异常自动上传默认关闭。独立 H5 将下列数字写入已有日志，沿用每日上传和留言板附件。字段顺序见独立 H5 的 `docs/development/state-and-debugging.md`。

- `dx.perf` 合并现有 5 秒前台样本，通常约 30 秒记录一次。连续两个窗口低于 20 FPS，或最长帧间隔达到 500 ms，或主线程长任务、收包等待、状态处理、同步渲染任一达到 100 ms 时，在该窗口结束时提前记录。收包等待包含客户端解码，不代表服务端往返时间。浏览器不支持长任务观测时标志位 2 为零。
- `dx.countdown` 记录同一倒计时减少超过 1.5 秒或显示跳过至少两秒的情况。排除换手、换座、留座状态变化、截止时间调整和回到前台后的最初两秒。
- 切后台、离桌、导出时发送已完成的统计，当前窗口已有至少 1 秒有效数据时一并计入。没有逐帧或逐包写入。

## MX 原有独立上报能力（供参考）

已接入 `POST /api/stats/client/click/log`，复用 MX `HttpClient` 的地址、`md5at` 认证及超时。平时只在内存统计，不周期性上传。默认在真实房间使用，DemoHost 不自动上传。

### MX 使用方式

牌桌设置菜单点击“上传诊断日志”。接口返回成功后显示诊断编号，可直接复制给客服/开发。成功提示代表接口成功响应，诊断编号是客户端生成并随 `extra_data` 保存的 UUID，不是接口返回的数据库主键。

自动上报条件：前台帧回调间隔至少 1000ms；连续两个 5 秒窗口 RAF FPS 小于 20；同一手、同一座位、同一截止时间的倒计时减少超过 1.5 秒，或可见整数读数一次减少至少 2；WebGL 上下文丢失；未捕获错误/Promise 拒绝。

自动上报每房间会话最多 **2 次尝试**，间隔至少 **60 秒**；手动上传独立限为 **3 次尝试**、间隔至少 **15 秒**，进行中的上传合并为同一个诊断编号。失败也消耗次数，不自动重试。自动异常延后 250ms 聚合相邻帧/读秒事件。切后台不统计，恢复后重置窗口和计时基线并保留恢复事件；恢复后的 2 秒不自动把读秒/帧间隔判为异常。离桌、切房、销毁或令牌切换会停止检测、解绑监听并取消在途诊断请求。

## 后台检索与字段

`records[].record_point`：

- `mx_table_diagnostic_manual`
- `mx_table_diagnostic_countdown-jump`
- `mx_table_diagnostic_frame-gap`
- `mx_table_diagnostic_low-raf-fps`
- `mx_table_diagnostic_webgl-context-lost`
- `mx_table_diagnostic_window-error`
- `mx_table_diagnostic_unhandled-rejection`

`record_time` 使用 Unix 毫秒，诊断 JSON 同时声明 `recordTimeUnit: "milliseconds"`。`room_type` 与 `game_type` 取当前房间/玩法，不拿房间 ID 充当类型。

解析 `records[].extra_data` 后：

| 字段 | 用途 |
| --- | --- |
| `schemaVersion`、`diagnosticID`、`sessionID`、`reason` | 版本、用户反馈编号、同一次房间会话、触发原因 |
| `context` | 房间/赛事/手数、本人座位、行动座位、`observer/seated`、布局、方向、桌布及动画开关、独立模式、zoom/transform、精简渲染 |
| `environment` | UA、平台、屏幕/视口、DPR、CPU 逻辑核心数、可用内存档位、Long Task/LoAF 支持情况、当前客户端模块文件名；可用时复用已有牌桌 WebGL 上下文读取 GPU |
| `summaries` | 最近约 60 秒、每 5 秒摘要（最多 12 个完整窗口及上传时当前窗口）：RAF FPS、最大帧间隔、超过 100/500/1500ms 次数、Long Task/LoAF 次数和峰值、apply/render 峰值、包数及 MX 解码排队峰值 |
| `events` | 最近 60 秒最多 30 条关键事件：身份变化、前后台、跳秒、截止时间变化、连接变化、长帧及异常；不保存任意错误消息或堆栈 |
| `recentPackets` | 最近 60 秒最多 12 个包的消息码和解码前排队时间；不保存包体 |
| `network` | 浏览器网络估计、重连次数、距最后收到包的时间；现有 H5 不向 MX 转发心跳，`heartbeatRttMs` 明确为空，不能把队列延迟或网络估计当成心跳 RTT |
| `memory` | 浏览器支持时的 JS 堆使用量/上限，以及上传时牌桌 DOM 节点数 |
| `timing` | 距最近恢复前台、距最近实际触碰牌桌的时间；未观察到对应事件时为 null。`idleMs` 是自实际触碰或开始采样以来的无触碰时长，`pointerObserved` 区分二者 |

`countdown-jump` 同时记录连续剩余时间差和实际整数显示的前值/后值/差值、帧回调间隔、系统时钟与单调时钟的偏差、头像/操作按钮位置。`countdown-deadline-change` 单独记录权威截止时间变化，避免把正常加时/同步归为同截止时间跳秒。

如何判断：读秒跳变与长帧同时出现，支持主线程/回调调度停顿；与 `maxApplyMs/maxRenderMs`、Long Task/LoAF 一起看处理负担。若现场仍卡而回调和数据正常，应继续检查绘制呈现，不能凭这些数据声称 GPU 正常。`paintTimingMeasured` 固定为 false：此检测器不测真实屏幕呈现帧率，也不读 CPU/GPU 使用率。

## 兼容与数据范围

- 浏览器随机 ID 用于 `device_id`，不是硬件序列号；浏览器无法获取 MAC，`mac_addr` 留空。模拟器与精确硬件机型不作识别，JSON 明确标记不支持；必填旧接口字段按 Web 兼容值填写。
- 不新建 WebGL 上下文采集 GPU；没有已创建的牌桌 WebGL 或扩展不可用时 GPU 为 null。避免诊断自身增加 GPU 初始化负担。
- 不上传 token、账号、昵称、头像地址、手牌、余额、聊天、坐标、完整 URL、错误消息或堆栈。认证仅保留在原 HTTP 请求头。
- 不保存性能摘要到本地存储，不做断线后的无限重试；仅浏览器随机 ID 持久化。换号/离桌停止旧会话上传。
- Long Task、LoAF、内存、网络估计等缺失时降级为空/不支持，RAF 与跳秒检测继续运行。

## 验证

真实测试账号通过本地 H5/MX 联调入口，旁观九人奥马哈“演-保JP-28”（90308872）时手动上传成功，并验证复制按钮。后台查询诊断 ID：`b4ea6091-bb21-409c-b5e2-daa5b7298c5c`。这是一次真实接口写入成功回显，没有另行查询后台数据库。

离线浏览器夹具 `/tests/fixtures/diagnostics-audit.html` 使用真实组件和检测器，仅把报告写到本页。人为阻塞主线程约 2100ms，自动生成一份旁观报告，捕获约 2107ms 帧间隔、头像跳秒、2100ms Long Task 与约 2107ms LoAF；紧接着再阻塞，报告数仍为 1，符合冷却限流。页面无 error 日志。此为合成阻塞验证，不是反馈者现场复现。

单元回归覆盖正常不上传、窗口/事件上限、同截止时间跳秒、显示整数边界、时钟跳变、截止时间校正、后台恢复、低帧率、上传去重及限流、失败不带任意错误正文、离桌/换号取消请求、未挂载视图即可销毁的宿主生命周期。

验证结果：全量 `npm test` 468 项通过；最终相关检测/倒计时/回合流程 24 项复测通过；主项目、夹具类型检查及完整 `npm run build`（两次 Vite 构建、声明输出）通过。保留构建的大 chunk 提示，`git diff --check` 通过。

功能需要随新客户端包部署后才会在远端页面生效；本轮未发布客户端包。
