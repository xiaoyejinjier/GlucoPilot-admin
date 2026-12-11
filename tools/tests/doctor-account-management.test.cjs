const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm')
const ts = require('typescript'), { parse } = require('@vue/compiler-sfc')
const root = path.resolve(__dirname, '../..')
const flush = () => new Promise(resolve => setImmediate(resolve))
const row = { doctorUserId: '20', opsId: '7', username: 'doctor_old', realName: '测试医生', doctorStatus: 'APPROVED', accountStatus: 1 }

function page(options = {}) {
  const state = { token: 'operator', calls: [], confirmations: [], errors: [], successes: [], warnings: [], unmount: [] }
  const auth = { role: options.role || 'admin', hasPermission: () => options.permission !== false }
  const api = {
    accounts: async (...args) => { state.calls.push(['accounts', ...args]); return { records: [row], total: 1 } },
    update: async (...args) => { state.calls.push(['update', ...args]); if (options.update) return options.update(...args) },
    remove: async (...args) => { state.calls.push(['remove', ...args]); if (options.remove) return options.remove(...args) },
    create: async (...args) => state.calls.push(['create', ...args])
  }
  const deps = {
    vue: { ref: value => ({ value }), reactive: value => value, computed: get => ({ get value() { return get() } }), onMounted: fn => fn(), onBeforeUnmount: fn => state.unmount.push(fn) },
    'vue-router': { useRouter: () => ({ push() {} }) },
    'element-plus': { ElMessage: { error: v => state.errors.push(v), success: v => state.successes.push(v), warning: v => state.warnings.push(v) }, ElMessageBox: { confirm: async (...args) => { state.confirmations.push(args); if (options.confirm) return options.confirm(...args) } } },
    '@element-plus/icons-vue': {}, '@/components/TablePagination.vue': {}, '@/components/NavigationArrow.vue': {},
    '@/stores/auth': { useAuthStore: () => auth }, '@/api/doctor-portal': { doctorApi: api }, '@/utils/request': { getAccessToken: () => state.token }
  }
  const content = parse(fs.readFileSync(path.join(root, 'src/views/doctors/DoctorAccountsView.vue'), 'utf8')).descriptor.scriptSetup.content
  const module = { exports: {} }
  vm.runInNewContext(ts.transpileModule(content + '\nmodule.exports={open,save,remove,form,visible,selected,rows,pageNum,deletingId,saving};', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { module, exports: module.exports, require: name => { assert.ok(deps[name], name); return deps[name] }, TextEncoder })
  return { ...module.exports, state, auth, dispose: () => state.unmount.forEach(fn => fn()) }
}

test('修改登录名、密码和状态提交绑定快照，错误保留输入，非法登录名不提交', async () => {
  const p = page(); await flush(); p.open(row); p.form.username = 'doctor_new'; p.form.password = 'password_456'; p.form.status = 0
  await p.save()
  const saved = p.state.calls.find(c => c[0] === 'update')
  assert.equal(saved[1], '20'); assert.deepEqual(JSON.parse(JSON.stringify(saved[2])), { status: 0, password: 'password_456', username: 'doctor_new', opsId: '7' })
  assert.equal(p.visible.value, false); assert.equal(p.form.password, '')
  p.open(row); p.form.username = 'invalid name'; await p.save(); assert.equal(p.state.calls.filter(c => c[0] === 'update').length, 1)
  const failed = page({ update: async () => { throw new Error('登录名已存在') } }); await flush(); failed.open(row); failed.form.username = 'doctor_taken'; failed.form.password = 'password_789'; await failed.save()
  assert.equal(failed.visible.value, true); assert.equal(failed.form.username, 'doctor_taken'); assert.equal(failed.form.password, 'password_789'); assert.equal(failed.state.errors[0], '登录名已存在')
})

test('删除需确认并携带当前账号，成功刷新且最后一行退到上一页', async () => {
  const p = page(); await flush(); p.pageNum.value = 2; await p.remove(row)
  assert.match(p.state.confirmations[0][0], /医生资质、历史问诊、订单和资金记录保留/)
  assert.deepEqual(Array.from(p.state.calls.find(c => c[0] === 'remove')), ['remove', '20', '7'])
  assert.equal(p.pageNum.value, 1); assert.equal(p.deletingId.value, ''); assert.equal(p.state.successes.length, 1)
  assert.equal(p.state.calls.filter(c => c[0] === 'accounts').length, 2)
})

test('取消、未开通或无权限不删除，服务失败不显示成功', async () => {
  const cancel = page({ confirm: async () => { throw 'cancel' } }); await flush(); await cancel.remove(row)
  assert.equal(cancel.state.calls.filter(c => c[0] === 'remove').length, 0); assert.equal(cancel.state.errors.length, 0); assert.equal(cancel.deletingId.value, '')
  const denied = page({ role: 'doctor' }); await flush(); denied.open(row); await denied.remove(row)
  assert.equal(denied.visible.value, false); assert.equal(denied.state.confirmations.length, 0)
  const inactive = page(); await flush(); await inactive.remove({ ...row, opsId: null }); assert.equal(inactive.state.confirmations.length, 0)
  const failed = page({ remove: async () => { throw new Error('医生账号已更新，请刷新后重试') } }); await flush(); await failed.remove(row)
  assert.equal(failed.state.successes.length, 0); assert.equal(failed.state.errors.length, 1); assert.equal(failed.deletingId.value, '')
})

test('确认期间切换账号或离开页面，不发送删除且重复点击不重复请求', async () => {
  let confirm
  const p = page({ confirm: () => new Promise(resolve => { confirm = resolve }) }); await flush()
  const first = p.remove(row); await p.remove(row); assert.equal(p.state.confirmations.length, 1)
  p.state.token = 'other-operator'; confirm(); await first
  assert.equal(p.state.calls.filter(c => c[0] === 'remove').length, 0)
  const left = page({ confirm: () => new Promise(resolve => { confirm = resolve }) }); await flush()
  const pending = left.remove(row); left.dispose(); confirm(); await pending
  assert.equal(left.state.calls.filter(c => c[0] === 'remove').length, 0)
})
