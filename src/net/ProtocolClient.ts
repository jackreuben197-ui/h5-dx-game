import type { HostTransport } from '../host/HostTransport.js';
import { PacketCodec, type Packet } from './PacketCodec.js';
import { receivedPacket } from '../core/NetworkDiagnostics.js';
import { duringInput, recovery, requestInput, step } from '../core/InputDiagnostics.js';
interface Decoder<T> {
  deserializeBinary(bytes: Uint8Array): { toObject(): T };
}
interface Pending {
  key: string;
  code: number;
  roomID: number;
  matchID: number;
  rpcID?: number;
  assignedRoom: boolean;
  accept: (packet: Packet) => boolean;
  fail: (error: Error, reason?: number) => void;
  retire: () => void;
}
/** Requests subscribe before send. Cancelled non-RPC requests remain quarantined until
 * their reply is drained or H5 confirms a new connection: code alone is not a request ID. */
export class ProtocolClient {
  private listeners = new Set<(packet: Packet) => void>();
  private errors = new Set<(error: Error) => void>();
  private epoch = 0;
  private disposed = false;
  private codec = new PacketCodec();
  private pending = new Map<string, Pending>();
  private retired = new Set<string>();
  private off: () => void;
  private rpcSeed = 0;
  private queue = Promise.resolve();
  constructor(
    private transport: HostTransport,
    private token: () => string,
    private timeoutMs = 10000,
    private decodeError?: (body: Uint8Array) => Error,
    private timing?: (code: number, queueMs: number) => void,
  ) {
    this.off = transport.subscribe((message) => {
      if (message.action === 'wsReconnected') {
        ++this.epoch;
        if(this.retired.size)recovery(3,0);
        this.retired.clear();
        return;
      }
      if (['wsClosed', 'wsReconnecting', 'wsReconnectFailed'].includes(message.action)) {
        ++this.epoch;
        this.failAll(new Error('连接已中断，等待 H5 恢复后重试'),28);
        return;
      }
      if (message.action !== 'wsMessage') return;
      const p = message.payload as { dataType?: string; data?: unknown } | undefined;
      if (p?.dataType !== 'binary') return;
      const raw = p.data;
      const arrived = performance.now();
      const epoch = this.epoch;
      const process = async () => {
        const data =
          typeof Blob !== 'undefined' && raw instanceof Blob ? await raw.arrayBuffer() : raw;
        if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data))
          throw new Error('房间二进制消息无效');
        if (!this.disposed && epoch === this.epoch) {
          const packet = this.codec.decode(data);
          receivedPacket(packet, arrived);
          try { this.timing?.(packet.code, performance.now() - arrived); } catch { /* Diagnostics cannot interrupt dispatch. */ }
          this.receive(packet);
        }
      };
      // Keep Blob conversion and typed-array frames in arrival order.
      this.queue = this.queue.then(process).catch(() => {
        const error = new Error('房间消息解析失败，请重新进入');
        this.failAll(error);
        for (const listener of this.errors) listener(error);
      });
    });
  }
  subscribe(listener: (packet: Packet) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  onError(listener: (error: Error) => void): () => void {
    this.errors.add(listener);
    return () => {
      this.errors.delete(listener);
    };
  }
  nextRpcID(): number {
    this.rpcSeed = (this.rpcSeed % 0xfffffffe) + 1;
    return this.rpcSeed;
  }
  /** CC fire-and-forget messages such as AgreePost still use the H5 WS bridge. */
  send(code:number,roomID:number,matchID:number,body:{serializeBinary():Uint8Array},signal:AbortSignal):void{
    signal.throwIfAborted();
    if(this.disposed)throw new Error('房间连接已关闭');
    this.transport.send('wsSend',{dataType:'binary',data:this.codec.encode(code,this.token(),roomID,matchID,body.serializeBinary())},0);
  }
  request<T>(
    code: number,
    roomID: number,
    matchID: number,
    body: { serializeBinary(): Uint8Array },
    decoder: Decoder<T>,
    signal: AbortSignal,
    rpcID?: number,
    onAssignedRoom?: (roomID: number) => void,
  ): Promise<T> {
    signal.throwIfAborted();
    if (onAssignedRoom && !(code === 1002 && roomID === 0 && matchID > 0)) throw new Error('无效的赛事分桌请求');
    const key = `${code}:${roomID}:${matchID}:${rpcID ?? ''}`;
    const ticket=requestInput(code);
    if (this.pending.has(key) || this.retired.has(key)) {
      ticket?.finish(this.pending.has(key)?15:16);
      return Promise.reject(new Error('上一条同桌请求尚未结束，请等待回包或网络重连后重试'));
    }
    return new Promise<T>((resolve, reject) => {
      let sent = false;
      const cleanup = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        this.pending.delete(key);
      };
      const fail = (error: Error, reason=22) => {
        if (sent && rpcID === undefined) this.retired.add(key);
        cleanup();
        if(sent && rpcID===undefined)ticket?.mark(step.retired);
        ticket?.finish(reason);
        reject(error);
      };
      const abort = () => fail(new DOMException('入桌已取消', 'AbortError'),27);
      const timer = setTimeout(() => fail(new Error(`房间请求超时（${code}）`),19), this.timeoutMs);
      const pending: Pending = {
        key,
        code,
        roomID,
        matchID,
        rpcID,
        assignedRoom: !!onAssignedRoom,
        fail,
        retire: () => {
          if (sent && rpcID === undefined) this.retired.add(key);
        },
        accept: (packet) => {
          const value = decoder.deserializeBinary(packet.body).toObject();
          if (rpcID !== undefined && (value as { rpcId?: number }).rpcId !== rpcID) return false;
          onAssignedRoom?.(packet.roomID);
          cleanup();
          if(ticket)ticket.reply((value as {status?:number} | undefined)?.status===0);
          resolve(value);
          return true;
        },
      };
      this.pending.set(key, pending);
      signal.addEventListener('abort', abort, { once: true });
      try {
        const bytes = this.codec.encode(
          code,
          this.token(),
          roomID,
          matchID,
          body.serializeBinary(),
        );
        sent = true;
        duringInput(ticket,()=>this.transport.send('wsSend', { dataType: 'binary', data: bytes }, 0));
        ticket?.sent(code);
      } catch (error) {
        sent = false;
        fail(error instanceof Error ? error : new Error('发送失败'),23);
      }
    });
  }
  private receive(packet: Packet): void {
    // Trace settlement messages before request matching or room filtering.
    // Do not log tokens, binary payloads, or private card values.
    if (import.meta.env?.DEV && [1026, 1101, 1127, 1119].includes(packet.code)) {
      console.info(`[MX WS receive ${packet.code}]`, {
        roomID: packet.roomID, matchID: packet.matchID, bodyBytes: packet.body.length,
      });
    }
    if (packet.code === 99) {
      let error = new Error('服务端拒绝房间请求（99）');
      try { error = this.decodeError?.(packet.body) ?? error; } catch { /* Keep the rejection if the error body is malformed. */ }
      this.failAll(error,29);
      return;
    }
    const retiredKey = `${packet.code}:${packet.roomID}:${packet.matchID}:`;
    if (this.retired.delete(retiredKey)) {
      if(packet.code===1006 || packet.code===1007 || packet.code===1025)
        recovery(2,packet.code===1006?1:packet.code===1007?2:3);
      return;
    }
    if (packet.code === 1002 && packet.matchID > 0 && this.retired.delete(`1002:0:${packet.matchID}:`)) return;
    for (const request of [...this.pending.values()]) {
      if (
        request.code !== packet.code ||
        (request.roomID !== packet.roomID && !request.assignedRoom) ||
        request.matchID !== packet.matchID
      )
        continue;
      try {
        if (request.accept(packet)) break;
      } catch {
        request.fail(new Error('房间协议体解析失败'));
      }
    }
    for (const listener of [...this.listeners]) listener(packet);
  }
  private failAll(error: Error, reason?: number): void {
    for (const pending of [...this.pending.values()]) pending.fail(error,reason);
  }
  destroy(): void {
    this.disposed = true;
    ++this.epoch;
    this.listeners.clear();
    this.errors.clear();
    this.off();
    this.failAll(new DOMException('客户端已销毁', 'AbortError'));
    this.retired.clear();
  }
}
