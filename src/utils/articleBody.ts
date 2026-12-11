export interface ArticleSegment { text: string; bold: boolean }

/** 只解析文章编辑器的受控p/strong格式，其他正文始终作为普通文本展示。 */
export function articleParagraphs(value?: string): ArticleSegment[][] {
  const body = value || ''
  const format = /^<div data-gp-format="bold-v1">(?:<p>[^<]*(?:<strong>[^<]*<\/strong>[^<]*)*<\/p>)+<\/div>$/
  if (!format.test(body)) return [[{ text: body, bold: false }]]
  const decode = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  return (body.slice('<div data-gp-format="bold-v1">'.length, -6).match(/<p>[\s\S]*?<\/p>/g) || [])
    .map(paragraph => (paragraph.slice(3, -4).match(/<strong>[^<]*<\/strong>|[^<]+/g) || [])
      .map(part => {
        const bold = part.startsWith('<strong>')
        return { text: decode(bold ? part.slice(8, -9) : part), bold }
      }))
}
