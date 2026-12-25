import assert from 'node:assert/strict'
import test from 'node:test'
import {connectProbe, activeProbe, writeDx} from '../.test-build/core/CrashProbe.js'

test('no dedicated host, no probe or diagnostic writes', t => {
  globalThis.window = new EventTarget()
  t.after(() => { delete globalThis.window })
  assert.equal(connectProbe(() => assert.fail()), undefined)
  assert.equal(activeProbe, undefined)
  let writes = 0
  writeDx({setItem(){writes++}}, 'test', 'ok', 8)
  assert.equal(writes, 1)
})

test('opt-in tracks shared pages once and releases the table, without exposing stored content', t => {
  const host = globalThis.window = new EventTarget()
  t.after(() => { activeProbe?.stop(); delete globalThis.window })
  const rows = []
  host.addEventListener('dx:crash-ready', e => e.preventDefault())
  host.addEventListener('dx:crash', e => rows.push(e.detail))
  const probe = connectProbe((p,flush) => p.sample(4,8,flush,1,0,0,0))
  const job = {}, tex = {}, image = {naturalWidth:1024,naturalHeight:1024}
  probe.start(job, 610, 1, 0)
  probe.retain(tex, image)
  probe.retain(tex, image)
  probe.release(tex)
  probe.release(tex)
  probe.finish(job,610,'receiver',1)
  probe.queue(0,0)
  writeDx({setItem(){}},'secret-key','secret-data',9)
  assert.throws(() => writeDx({setItem(){throw Error('quota')}}, 'secret-key','x',8))
  probe.flush()
  assert.deepEqual(rows.findLast(r=>r.event==='cr.render').values.slice(5,8), [4096,1,1])
  assert.deepEqual(rows.find(r=>r.event==='cr.prop').values.slice(7),[0,4096,0])
  assert.deepEqual(rows.find(r=>r.event==='cr.queue').values.slice(0,2),[1,1])
  assert.equal(rows.findLast(r=>r.event==='cr.dxio').values[3],1)
  assert.doesNotMatch(JSON.stringify(rows),/secret/)
  probe.stop()
  const count = rows.length
  host.dispatchEvent(new CustomEvent('h5:crash-probe',{detail:{flush:true}}))
  assert.equal(rows.length,count)
  assert.equal(activeProbe,undefined)
})
