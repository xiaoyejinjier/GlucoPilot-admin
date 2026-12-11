const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const moduleValue = { exports: {} }
const code = fs.readFileSync(path.resolve(__dirname, '../../src/utils/articleBody.ts'), 'utf8')
vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  { module: moduleValue, exports: moduleValue.exports })
const { articleParagraphs } = moduleValue.exports

test('审核预览恢复受控加粗及换行，实体只解码一次', () => {
  const result = articleParagraphs('<div data-gp-format="bold-v1"><p>原文<strong>&lt;script&gt;&amp;lt;</strong></p><p>第二行</p></div>')
  assert.equal(result[0][0].text, '原文')
  assert.equal(result[0][1].text, '<script>&lt;'); assert.equal(result[0][1].bold, true)
  assert.equal(result[1][0].text, '第二行')
})

test('普通正文与非白名单HTML均作为文本，组件不使用v-html', () => {
  for (const source of ['普通正文\n下一行', '<img src=x onerror=alert(1)>', '<div data-gp-format="bold-v1"><p><a href="x">链接</a></p></div>']) {
    const result = articleParagraphs(source)
    assert.equal(result.length, 1); assert.equal(result[0][0].text, source); assert.equal(result[0][0].bold, false)
  }
  const component = fs.readFileSync(path.resolve(__dirname, '../../src/components/ArticleBody.vue'), 'utf8')
  assert.doesNotMatch(component, /v-html/)
})
