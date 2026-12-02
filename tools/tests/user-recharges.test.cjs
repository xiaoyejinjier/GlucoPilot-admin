const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { parse } = require('@vue/compiler-sfc')
const root = path.resolve(__dirname, '../..')
const flush = () => new Promise(resolve => setImmediate(resolve))

function execute(source, deps, globals = {}) {
  const module = { exports: {} }
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, {
    module, exports: module.exports, URLSearchParams,
    require: name => { assert.ok(deps[name], name); return deps[name] }, ...globals
  })
  return module.exports
}

function drawer(list) {
  const state = { token: 'admin-one', calls: [], watchers: [], unmount: [] }
  const props = { modelValue: true, user: { id: '1', nickname: '测试用户' } }
  const vue = {
    ref: value => ({ value }), reactive: value => value,
    computed: get => ({ get value() { return get() } }),
    watch: (_get, callback, options) => {
      state.watchers.push(callback)
      if (options?.immediate) callback()
    },
    onBeforeUnmount: fn => state.unmount.push(fn)
  }
  const source = parse(fs.readFileSync(path.join(root, 'src/components/UserRechargeDrawer.vue'), 'utf8'))
    .descriptor.scriptSetup.content
  const result = execute(source + '\nmodule.exports={rows,error,loading,status,page,load,search,changePage,changeSize}', {
    vue, '@element-plus/icons-vue': {},
    '@/api/recharges': { listUserRecharges: async (id, query) => {
      state.calls.push({ id, query })
      return list ? list(id, query) : { records: [], total: 0 }
    } },
    '@/utils/request': { getAccessToken: () => state.token },
    '@/utils/format': { fmtTime: value => value }
  }, { defineProps: () => props, defineEmits: () => () => {} })
  return { ...result, state, props, changed: () => state.watchers[0](), dispose: () => state.unmount.forEach(fn => fn()) }
}

test('充值接口按用户ID查询，金额快照保持精度且不把缺失余额显示成零', async () => {
  const calls = []
  const api = execute(fs.readFileSync(path.join(root, 'src/api/recharges.ts'), 'utf8'), {
    '@/utils/request': { get: async url => calls.push(url) }
  })
  await api.listUserRecharges('22', { pageNum: 2, pageSize: 20, status: 'PAID' })
  let url = new URL(calls[0], 'https://example.test')
  assert.equal(url.pathname, '/admin/v1/users/22/recharge-orders')
  assert.equal(url.searchParams.get('status'), 'PAID')
  assert.equal(url.searchParams.get('pageNum'), '2')
  await api.listUserRecharges('23', { pageNum: 1, pageSize: 10 })
  url = new URL(calls[1], 'https://example.test')
  assert.equal(url.searchParams.has('status'), false)
  assert.equal(api.rechargeMoney(null), '—')
  assert.equal(api.rechargeMoney(0), '¥0.00')
  assert.equal(api.rechargeMoney('9007199254740993'), '¥90071992547409.93')
  assert.equal(api.rechargeStatus('CLOSED').label, '已关闭')
  assert.equal(api.rechargeStatus('UNCONFIRMED').label, 'UNCONFIRMED')
})

test('充值抽屉筛选与分页始终带所选用户，换人重新加载全部状态', async () => {
  const p = drawer(async () => ({ records: [{ orderNo: 'r1' }], total: 60 }))
  await flush()
  assert.equal(p.state.calls[0].id, '1')
  assert.equal(p.state.calls[0].query.status, undefined)
  p.status.value = 'PAID'
  await p.search()
  await p.changePage(2)
  assert.equal(p.state.calls.at(-1).id, '1')
  assert.equal(p.state.calls.at(-1).query.pageNum, 2)
  assert.equal(p.state.calls.at(-1).query.status, 'PAID')
  await p.changeSize(20)
  assert.equal(p.state.calls.at(-1).query.pageNum, 1)
  assert.equal(p.state.calls.at(-1).query.pageSize, 20)
  p.props.user = { id: '2', nickname: '另一个用户' }
  p.changed()
  assert.equal(p.rows.value.length, 0)
  await flush()
  assert.equal(p.state.calls.at(-1).id, '2')
  assert.equal(p.state.calls.at(-1).query.status, undefined)
  p.dispose()
})

test('快速切换用户时，旧充值请求不会覆盖新用户的数据', async () => {
  const pending = []
  const p = drawer(() => new Promise(resolve => pending.push(resolve)))
  p.props.user = { id: '2', nickname: '第二人' }
  p.changed()
  pending[1]({ records: [{ orderNo: 'second-user' }], total: 1 })
  await flush()
  pending[0]({ records: [{ orderNo: 'first-user' }], total: 1 })
  await flush()
  assert.equal(p.rows.value[0].orderNo, 'second-user')
  p.dispose()
})

test('关闭、离页或换账号后不回填充值记录，请求失败明确显示错误', async () => {
  for (const mode of ['close', 'dispose', 'account']) {
    let done
    const p = drawer(() => new Promise(resolve => { done = resolve }))
    if (mode === 'close') { p.props.modelValue = false; p.changed() }
    if (mode === 'dispose') p.dispose()
    if (mode === 'account') p.state.token = 'admin-two'
    done({ records: [{ orderNo: 'private' }], total: 1 })
    await flush()
    assert.equal(p.rows.value.length, 0, mode)
  }
  const failed = drawer(async () => { throw new Error('failed') })
  await flush()
  assert.match(failed.error.value, /失败|failed/)
  assert.equal(failed.loading.value, false)
  const invalid = drawer(async () => ({ total: 1, records: null }))
  await flush()
  assert.match(invalid.error.value, /格式/)
})

test('记录减少导致页码越界时自动回退，非法用户不会退化为查询全部', async () => {
  const p = drawer(async () => ({ records: [], total: 0 }))
  await flush()
  await p.changePage(3)
  assert.equal(p.state.calls.at(-2).query.pageNum, 3)
  assert.equal(p.state.calls.at(-1).query.pageNum, 1)
  assert.equal(p.page.pageNum, 1)
  const count = p.state.calls.length
  p.props.user = { id: 'invalid', nickname: '错误用户' }
  p.changed()
  await flush()
  assert.equal(p.state.calls.length, count)
  assert.match(p.error.value, /编号无效/)
  p.dispose()
})
