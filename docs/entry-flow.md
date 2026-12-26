# 普通德州入桌与数据绑定

更新：2026-11-11。跨机器路径、外部依赖、真实 H5 挂载方式及最新验收状态见 [AGENTS.md](../AGENTS.md)。

## 对应 CC 源码

| CC | MX |
| --- | --- |
| `MainUtils.ts` 的 enterTable / syncUser / wsMessage | `H5EntryController` / `HostSessionData` / `H5BridgeTransport` |
| `TexasGameplayEntrance.messageLayerEnterAsync` | `EnterRoomProcedure.run` |
| `requestRoomInfoAsync` / `checkCanEnterAsync` | `RoomsRequest` / `RoomEntryPolicy` |
| `requestEnterAsync` | `EnterRoomRequest` |
| `PacketHead` / `ProtocolAgency` | `PacketCodec` / `ProtocolClient` |
| `EnterRoom.ts` / `SyncEnter.ts` | `EnterRoomMapper` |
| `DataBind.ts` | `observable` / `bindEvent` / `BindingScope` |
| `SeatManager` / `Seat` / public cards | `TableLayout` / `SeatView` / `PublicCardsView` |

## 完整调用链

1. Vue 的容器 DOM 挂载后调用 `mountMxGame(div)`。H5 联调和发布入口根据路由确定链接类型，官网后台预加载牌桌 UI，私域在 H5 首个路由实际绘制后启动后台预加载。提前进桌与后台预载共用加载任务。独立嵌入默认在后台预加载。
2. MX 安装兼容 `CocosBridge`，发 `ccReady`；H5 发 `h5Ready`，MX 回 `ccAck`。H5 发 `syncUser`、`syncToken`，或在 enterTable 附带 token。凭据只留内存，不写进模型快照或日志。
3. H5 按现有流程确保 WS 已 OPEN 并发送 REGISTER，再发送 enterTable；MX 不另建连接。
4. 显示加载页，等共享 UI 预加载 Promise 完成。
5. 发 `ClientMessageRooms`（202，包头 roomID/matchID 为 0），以唯一 rpcId 匹配回包，按 rid 找目标房间。
6. 检查房间未关闭、普通德州现金桌、2–9 人、非加密牌。服务端返回的 room record 才是权威信息，不以列表缓存替代。
7. 发 `ClientMessageEnterRoom`（1002）：room、空 GPS、observer、mttPartialBringIn=0、wantSeat=WST_BOTH；收到 status=0 的对应 roomID/matchID 快照才进入 table 状态。进入观战不申请或校验定位，避免授权后定位仍不准确、不可用或超时导致进房立即退回列表。IP 由服务端识别连接来源，入桌和坐下协议不另传 IP；服务端 IP/GPS 拒绝状态及 Error(99) 的实际业务错误沿用共享词库显示。
8. 原始 RoomRecord 和快照留在 `ProtocolRoomData`；Mapper 转为 UI 模型，Presenter 更新 TableData，组件通过装饰器订阅数据。空座、观战 mySeat=0、弃牌、延迟看牌和当前操作者真实手牌按快照恢复。没有手牌轮数据时清空公共牌与底池。
9. H5 发 `wsReconnected` 后请求 `ClientMessageSyncEnter`（1025），静态替换全量快照；不重播动画。

普通现金桌每次新入座或返桌前检查权威 `RoomInfo.limitGps`，并兼容 `RoomRecord.limitGpsOn`，避免列表字段遗漏而跳过定位。开启限制时请求浏览器高精度、非缓存当前位置，通过带 GPS 的 EnterRoom 上传，应用完整快照并再次校验座位、会话后才发送 Seated；当前 Seated 协议没有 GPS 字段。普通桌沿 CC 坐标协议，不套用 H5 MTT 报名独立的 50 米精度门槛：校验坐标范围、非负有限精度及不超过 5 分钟的新鲜度，兼容毫秒小数和不超过 5 秒的时钟偏差，真实坐标交服务端判断距离。首次用 getCurrentPosition 获取真实高精度位置，浏览器获取超时为 20 秒；临时不可用或超时后进入一次恢复阶段，优先用 watchPosition 持续接收高精度、非缓存位置（原生超时 30 秒），缺少完整 watch/clearWatch 能力时兼容再次 getCurrentPosition。恢复阶段短暂报不可用不立即终止，首次此类回调后提供 30 秒前台恢复窗口，重复错误不延长窗口；进入系统设置等后台场景暂停该窗口，回到前台重新给恢复时间。权限被明确拒绝时立即提示，不自动重复授权；授权弹窗由浏览器策略决定。首次授权等待不设应用墙钟超时，遵循 [Geolocation 超时规则](https://www.w3.org/TR/geolocation/#timeout-member)。成功、取消、离桌或失败后立即清理 watcher、定时器及页面监听，获取流程结束后不保留持续定位监听。不依赖定位权限查询、持久化缓存或无痕模式检测。定位失败不发送 Seated，保留牌桌、带入报价及原弹窗，用户可以直接再次确认；已经发送房间/入座请求的失败仍按原流程重新同步。补充筹码和普通重连继续走原协议。31027 显示共享词条“IP相同，无法坐下”，31028 显示“GPS位置相近，无法坐下”；旧 H5 宿主缺词时使用 MX 依赖的共享词库回退，保留宿主已有翻译并同步语言。

进房被服务端拒绝等失败会先通过 H5 toast 显示具体原因，再返回来源列表；定位失败只阻止坐下，不触发离桌或退回列表。取消进房会中止请求订阅，旧异步任务不能写回新房间或弹出旧错误。无 rpcId 的同桌请求取消/超时后，保留隔离标记，直到旧回包被丢弃或 H5 确认新连接；不把下一条同 code 回包盲当作新请求成功。

定位链路输出 `[MX GPS]` 诊断，记录同次请求/各次尝试的获取方式（get/watch）、开始、等待恢复、成功、失败或取消，附浏览器错误码、单次/总耗时、报告精度、位置年龄、在线提示、安全上下文及页面可见状态。错误码 1 是拒绝权限，2 是暂时无法提供位置，3 是获取超时；2 不能单独证明运营商或网络故障，`online` 也不代表定位服务可达。耗时包含用户授权及页面可见性等待，不直接等同于网络延迟。日志只含这些元数据，不包含经纬度、账号、token 或原始浏览器错误消息，不发新增上报请求。H5 开发环境或显式开启 `VITE_DEBUG_CONSOLE=true` 的测试包可通过已有 LOG 面板查看/复制；普通生产包可由浏览器调试器查看。诊断失败不影响定位。最终定位失败在原入座弹窗的本地化提示后附 `（错误码-总秒数s）`，例如 `（3-50.0s）`；生产部署无需开放调试面板，用户可直接截图反馈。总秒数包含授权和后台等待，不能直接当作定位服务或网络耗时。编号 1/2/3 保留实际浏览器错误码，分别为权限拒绝、位置不可用、超时；TIMEOUT 为应用恢复窗口到期（不冒充浏览器返回的 3），API 为接口不可用或调用异常，DATA 为位置校验失败。提示不包含经纬度及浏览器原始错误消息，取消流程不展示定位失败诊断。定位成功后再次入座仍重新请求真实位置，不在前端复用上次坐标。

服务端入站包按 H5 当前转发格式读取：无前 4 字节长度，55 字节包头（code 后为 `BQMN`）；出站含长度，59 字节包头，big endian，protobuf version 2。TypedArray 的 byteOffset/byteLength 被保留。64 位 roomID/matchID 超出 JS 安全整数范围会明确报错，不截断成另一个 ID。

## Vue 容器示例

```vue
<template><div ref="host" class="mx-host" /></template>
<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { mountMxGame } from './client/mx-game.js';
const host = ref<HTMLDivElement>();
let client: ReturnType<typeof mountMxGame> | undefined;
onMounted(() => { client = mountMxGame(host.value!, { layout: 'portrait' }); });
onBeforeUnmount(() => client?.destroy());
</script>
<style scoped>.mx-host { position: absolute; inset: 0; }</style>
```

同时加载 `dist/client/.vite/manifest.json` 中的 CSS。不要再启动 Cocos runtime，也不要把 MX 挂在会被 `h5Hide` 一起隐藏/销毁的大厅路由节点里。容器应与原 GameDiv 同层，Vue 路由只控制大厅。

`client.element` 是完整 UI DIV，可以 append 到另一个容器，数据和监听不会重建。`client.destroy()` 销毁 UI、动画、观察器、绑定、网络请求和桥接。

## 单独更换公共牌 UI

```ts
mountMxGame(hostDiv, {
  components: {
    publicCards(data) {
      const root = document.createElement('div');
      const render = () => { root.textContent = data.state.cards.join(', '); };
      const off = data.on('board:change', render);
      render();
      return {
        root,
        cancel() {},
        destroy() { off(); root.remove(); },
      };
    },
  },
});
```

正式组件建议像 `PublicCardsView` 一样一个 class 一个文件，通过 `BindingScope` + `@bindEvent` 自动首次对齐和解绑。位置由 TableLayout/父组件安排；自定义座位组件实现 `place(SeatPlacement)`，不修改座位 ID 或入桌协议。

## 持续消息与界面刷新

`wsMessage → ProtocolClient → TexasMessageHandler switch → 原名消息函数 → ProtocolRoomData → EnterRoomMapper / 专属面板数据 → @observable → @bindEvent → DOM`

- 消息函数只接触协议对象和数据，不能操作 DOM。新增消息沿 CC 名称放在 `src/net/messages/texas`，在 TexasMessageHandler 的 switch 接入；不增加 XxxHandler 后缀，不迁往 logic/messages。
- 配置、表情、战绩、牌谱有当前房间内的专属数据事件，不用全局广播重建桌面。GameplayTableSettingData 的 basicInfo/roomPermissions 变化直接绑定配置弹窗。
- 已接入 StartInfo、ActionAll、PublicCards、HandClear、ChipsChange、SeatedOthers、Seated、Standup、Showcards、SidePots、Winner、KeepSeat、AutoOp、AddTimeOthers、BringIn、StoreChips、Roomers、PublicReplay、PlayerJackpotSummary、BroadcastMsg、GetMsg。LeaveNotification 通知控制器关闭本地桌面。
- 入桌和 SyncEnter 按收到完整快照的包位置划分增量；快照之前的消息已被快照包含，之后的消息按序应用。帧按房间/match 过滤，取消和旧连接的 Blob 回调不能串入新会话。
- 每次增量先写候选数据，验证后才发布；公共牌漏轮、数据缺失等触发 SyncEnter。重复公共牌、旧手 Winner 不重复展示。
- ActionLimit 映射到现有操作区；ActionRequest 等待回应，筹码变化由 ActionAll 广播确认。UC 桌的 clubId 来自已有房间钱包接口，不冒用大厅筛选俱乐部。
- HTTP 沿用 CC 的 JSON POST、md5at、X-Club、code/message/data 契约。登录 token 从外壳同步，客户端不保存账号密码。

## 外壳与配置边界

H5 在同级独立 `../h5-game` 仓库维护，开发和发布也可通过 `MX_H5_ROOT` 指定其他工作区。DX 保留历史目录 `deps/h5-game`。开发与发布默认读取同级独立仓库。H5 需求只在其独立仓库提交，MX 适配不修改外壳源码或 `.env`。`release:web-mobile` 在临时副本中组合外壳与 MX 为静态发布目录；生成的入口在独立 DIV 上调用 `mountMxGame`，双工消息全走 bridge。

只有 HTTP 在 MX 内直连。地址和超时放在 `src/config/HttpConfig.ts`，`HttpClient` 默认读取该配置，凭据仍来自外壳同步的登录上下文。WS 不配置地址、不创建连接，发包使用 `wsSend`，回包监听 `wsMessage`，重连恢复监听 `wsReconnected`。

## 第三方商户接入

H5 通过 `CocosBridge` 发送 `syncPartnerMode`，携带 token、partnerId、entryMode、clubId 、initializing 及有效 features。缓存返桌在 initializing=false 后恢复。`PartnerMode` 统一管理牌桌侧界面限制；token 更换、空 token 及宿主销毁时清理。显式 show / hide / redirect 沿用 H5 的计算结果，充值跳转通过 `partnerFeatureAction { key }` 回交 H5。

购钻页签、目录 / 下单 / 交易员申请、玩家钻石余额与赠送入口、客服按钮均消费该状态。规则只控制功能，不改变牌桌协议、钱包归属、渠道 UC 计费或服务端授权。禁止将 diamond:hide 直接当作免费计费开关。

牌桌实际进入 hidden 时，`MxGameClient` 发出 `h5Show { reason: 'tableHidden', roomId, matchId }`；异常返回兼容 `partnerLeaveTable`。只有这些明确退出消息才允许 H5 发起模式二钱包同步，客服等面板显示不能触发转出。销毁为 destroyed 状态，不伪装正常离桌。

H5 恢复、外链及宿主事件约定见[跨端接入说明](../../h5-game/docs/development/integration.md)。测试中的模拟票据 / 资金不能替代真实票据、结算及钱包补偿验收。

## 玩法覆盖边界

2–9 人普通德州的核心消息、俱乐部钱包坐下/买入/补充/站起/带出/留座已接入，但不代表其他玩法和业务已完成。奥马哈4/5/6张、6+和保险（含EV）已接入并有真实牌局记录；加密牌、视频/人脸坐下、非俱乐部钱包等仍需逐项迁移；返回大厅不会自动发送带出请求。WIN/ALLIN、桌布、表情等有独立 Spine 渲染，牌谱/战绩已有详情与定向数据绑定。真实服务器验证和离线二进制回放必须区分记录；当前视觉验收状态以 AGENTS.md 为准。


MTT 使用独立入口：H5 `enterMtt` → `MSG_R_MTT_DETAIL`（当前协议204）→ `EnterRoom(1002)`，参赛分桌请求 roomID=0、matchID>0、wantSeat=WST_NO；返回的真实房间号用于后续操作和重连。101通知以消息体的赛事和房间为准，只有等待换桌的参赛玩家跟随；普通现金桌的房间过滤不放宽。淘汰后继续观战要先得到原桌观战快照，结算和报名仍使用H5原面板/路由。代码和协议回归已覆盖。2026-11-13 在 98981498、94981498、95981370 完成真实入桌、升盲、结算及淘汰后观战快照核对；95981370 观察到从 2 号桌换到 1 号桌。下一盲注与升盲倒计时已补齐。旧 deps/H5 副本的结算组件未消费继续观战参数；已改用现有外部 H5（e0afbd9）的同版组件，在95981370真实淘汰后实际点击继续观战并保留原桌，未修改外部源码。服务端 accountChips=0 时按 CC 原条件不展示重购，不能把详情页钱包余额直接替代该字段。弹窗重购资格差异、增购和休息仍待完整实服验收，不代表全部 MTT 功能已通过。
