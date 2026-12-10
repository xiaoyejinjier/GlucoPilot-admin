const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const ts=require('typescript'),{parse}=require('@vue/compiler-sfc'),root=path.resolve(__dirname,'../..')
function execute(source,deps){const module={exports:{}};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module,exports:module.exports,URLSearchParams,require:name=>{assert.ok(deps[name],name);return deps[name]}});return module.exports}
const waiting={id:'9',patientId:'1',patientName:'患者',title:'血糖情况求助',topic:'GLUCOSE',status:'WAITING',doctorUserId:null,version:'4',symptoms:'这是一份完整的问题情况描述。',glucoseNote:'',medicationNote:'',anonymous:true}
function mount(overrides={},confirm=async()=>true){
 const state={token:'admin-one',calls:[],messages:[],unmount:[],confirmations:[]}
 const api={page:async()=>({records:[waiting],total:1}),detail:async()=>({request:{...waiting},imageMediaIds:['20']}),topics:async()=>[{code:'GLUCOSE',name:'血糖波动'}],update:async(...args)=>state.calls.push({kind:'update',args}),remove:async(...args)=>state.calls.push({kind:'remove',args}),...overrides}
 const source=parse(fs.readFileSync(path.join(root,'src/views/doctors/ConsultationRequestsView.vue'),'utf8')).descriptor.scriptSetup.content
 const page=execute(source+'\nmodule.exports={load,open,save,remove,selected,form,records,visible,stale,editable}',{
  vue:{ref:value=>({value}),onMounted(){},onBeforeUnmount:fn=>state.unmount.push(fn)},
  'element-plus':{ElMessage:{error:m=>state.messages.push(m),warning:m=>state.messages.push(m),success:m=>state.messages.push(m)},ElMessageBox:{confirm:async(...args)=>{state.confirmations.push(args);return confirm()}}},
  '@/api/consultation-requests':{consultationRequests:api},'@/utils/request':{getAccessToken:()=>state.token},'@/components/TablePagination.vue':{}
 });return{page,state}
}
test('管理端完整回填待接诊求助，保存原图片和版本，已接诊不可修改但可删除',async()=>{
 const {page,state}=mount();await page.open(waiting);page.form.value.title='修改后的求助标题';await page.save()
 const call=state.calls[0];assert.equal(call.kind,'update');assert.equal(call.args[0],'9');assert.equal(call.args[1].version,'4');assert.equal(call.args[1].imageMediaIds[0],'20')
 await page.open({...waiting});page.selected.value.status='IN_PROGRESS';await page.save();await page.remove(page.selected.value)
 assert.equal(state.calls.length,2)
 assert.equal(state.calls[1].kind,'remove');assert.deepEqual(Array.from(state.calls[1].args),['9','4'])
})
test('管理员各状态删除使用展示版本，确认弹窗说明保留问诊单和资金记录',async()=>{
 const {page,state}=mount()
 for(const status of ['WAITING','IN_PROGRESS','REPORT_READY','CLOSED'])await page.remove({...waiting,status})
 assert.equal(state.calls.length,4)
 assert.ok(state.calls.every(call=>call.kind==='remove'&&call.args[1]==='4'))
 assert.ok(state.confirmations.every(args=>args[0].includes('问诊单')&&args[0].includes('流水')))
 const source=fs.readFileSync(path.join(root,'src/views/doctors/ConsultationRequestsView.vue'),'utf8')
 assert.doesNotMatch(source,/:disabled="!editable\(row\)\s*\|\|\s*saving"/)
})
test('删除取消或确认期间切换账号不发送请求，版本冲突会刷新列表',async()=>{
 const cancelled=mount({},async()=>{throw new Error('cancel')});await cancelled.page.remove({...waiting,status:'REPORT_READY'})
 assert.equal(cancelled.state.calls.length,0)
 let confirm
 const old=mount({},()=>new Promise(done=>{confirm=done}))
 const task=old.page.remove({...waiting,status:'IN_PROGRESS'});old.state.token='admin-two';confirm();await task
 assert.equal(old.state.calls.length,0)
 let reloads=0
 const conflict=mount({remove:async()=>{throw Object.assign(new Error('记录已更新'),{code:40900})},page:async()=>{reloads++;return{records:[waiting],total:1}}})
 await conflict.page.remove({...waiting,status:'REPORT_READY'})
 assert.equal(reloads,1);assert.ok(conflict.state.messages.includes('记录已更新'))
})
test('管理端冲突保留填写内容，过期详情或换账号后的响应不回填',async()=>{
 const h=mount({update:async()=>{throw Object.assign(new Error('记录已更新'),{code:40900})}})
 await h.page.open(waiting);h.page.form.value.symptoms='保留这份修改后的详细问题描述。';await h.page.save()
 assert.equal(h.page.stale.value,true);assert.equal(h.page.form.value.symptoms,'保留这份修改后的详细问题描述。')
 let resolve;const old=mount({detail:()=>new Promise(done=>{resolve=done})})
 const task=old.page.open(waiting);old.state.token='admin-two';resolve({request:waiting,imageMediaIds:[]});await task
 assert.equal(old.page.selected.value,null)
})
test('管理接口使用独立权限路径，删除通过JSON传展示版本，ID保持字符串',async()=>{
 const calls=[],api=execute(fs.readFileSync(path.join(root,'src/api/consultation-requests.ts'),'utf8'),{'@/utils/request':{get:async(...args)=>calls.push(args),put:async(...args)=>calls.push(args),request:async(...args)=>calls.push(args)}}).consultationRequests
 await api.remove('9007199254740993','12');assert.equal(calls[0][0],'/admin/v1/consultations/9007199254740993')
 assert.equal(calls[0][1].method,'DELETE');assert.deepEqual(JSON.parse(calls[0][1].body),{version:'12'})
 await api.page('WAITING','血糖',2,10);const url=new URL(calls[1][0],'https://example.test');assert.equal(url.searchParams.get('pageNum'),'2');assert.equal(url.searchParams.get('keyword'),'血糖')
})
