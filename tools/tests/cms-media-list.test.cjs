const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const root = path.resolve(__dirname, '../..')
const source = fs.readFileSync(path.join(root, 'src/utils/cms-media-list.ts'), 'utf8')
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText
const mod = { exports: {} }
vm.runInNewContext(code, { exports: mod.exports, module: mod })
const { isManagedPurpose, filterMediaRows, paginateRows, MANAGED_CMS_PURPOSES } = mod.exports

const rows = [
  { id: 1, name: '资讯配图 #1', bizType: 'news', uploader: 'editor01', url: '/api/v1/cms/images/1' },
  { id: 2, name: '轮播 #2', bizType: 'banner', uploader: 'editor01', url: '/api/v1/cms/images/2' },
  { id: 3, name: '资讯视频 #3', bizType: 'news-video', uploader: 'admin', url: '/api/v1/cms/videos/3' },
  { id: 4, name: '资讯配图 #4', bizType: 'news', uploader: 'ops', url: '/api/v1/cms/images/4' }
]

test('managed purposes exclude banner', () => {
  assert.deepEqual([...MANAGED_CMS_PURPOSES], ['news', 'news-video'])
  assert.equal(isManagedPurpose('news'), true)
  assert.equal(isManagedPurpose('news-video'), true)
  assert.equal(isManagedPurpose('banner'), false)
})

test('filterMediaRows drops banner and respects purpose plus keyword', () => {
  assert.deepEqual(filterMediaRows(rows).map((r) => r.id), [1, 3, 4])
  assert.deepEqual(filterMediaRows(rows, { purpose: 'news' }).map((r) => r.id), [1, 4])
  assert.deepEqual(filterMediaRows(rows, { purpose: 'news-video' }).map((r) => r.id), [3])
  assert.deepEqual(filterMediaRows(rows, { keyword: 'admin' }).map((r) => r.id), [3])
  assert.deepEqual(filterMediaRows(rows, { keyword: '4' }).map((r) => r.id), [4])
  assert.deepEqual(filterMediaRows(rows, { purpose: 'news', keyword: 'editor' }).map((r) => r.id), [1])
})

test('paginateRows clamps overflow pages', () => {
  const filtered = filterMediaRows(rows)
  assert.deepEqual(paginateRows(filtered, 1, 2).records.map((r) => r.id), [1, 3])
  assert.equal(paginateRows(filtered, 9, 2).pageNum, 2)
  assert.deepEqual(paginateRows(filtered, 9, 2).records.map((r) => r.id), [4])
  assert.equal(paginateRows([], 3, 10).pageNum, 1)
  assert.deepEqual(paginateRows([], 3, 10).records, [])
})

test('MediaView no longer offers banner purpose', () => {
  const view = fs.readFileSync(path.join(root, 'src/views/content/MediaView.vue'), 'utf8')
  assert.doesNotMatch(view, /value:\s*'banner'|label:\s*'轮播/)
  assert.match(view, /资讯配图/)
  assert.match(view, /资讯视频/)
  assert.equal(fs.existsSync(path.join(root, 'src/views/content/BannerView.vue')), false)
})

test('MediaView purpose select applies immediately and reload syncs filters', () => {
  const view = fs.readFileSync(path.join(root, 'src/views/content/MediaView.vue'), 'utf8')
  assert.match(view, /v-model="query\.purpose"[^>]*@change="search"/)
  assert.match(view, /function reload\(\)\s*\{[\s\S]*?applied\.purpose = query\.purpose[\s\S]*?void load\(\)/)
  assert.match(view, /class="filter-result"/)
  assert.match(view, /appliedPurposeLabel/)
})
