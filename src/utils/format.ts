export function fmtTime(s: string): string {
  if (!s) return '-'
  return s.replace('T', ' ').slice(0, 16)
}

export function nowStr(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function humanSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** 血型枚举 → 文案：0未知/1A/2B/3AB/4O，越界或空值按未知 */
export function bloodTypeLabel(code: number | null | undefined): string {
  const table = ['未知', 'A', 'B', 'AB', 'O']
  if (code == null || !Number.isInteger(code) || code < 0 || code >= table.length) return '未知'
  return table[code]
}

/** 生日展示：precision=0 → YYYY-MM，否则 YYYY-MM-DD；空值返回 ''（只做字符串切分，不解析日期） */
export function birthDateText(iso: string | null | undefined, precision: number | null | undefined): string {
  const v = (iso || '').trim()
  if (!v) return ''
  return precision === 0 ? v.slice(0, 7) : v.slice(0, 10)
}

/** 注销原因 1不再使用/2隐私/3体验/4其他；文案与小程序 CANCEL_REASONS 保持一致；空值显示「未填写」 */
export function cancelReasonLabel(code: number | null | undefined): string {
  const table: Record<number, string> = { 1: '不再使用', 2: '隐私顾虑', 3: '功能不满意', 4: '其他' }
  return code == null ? '未填写' : table[code] || '未填写'
}

/** 注销验证方式 1短信/2邮箱/3微信；空值显示「—」 */
export function cancelChannelLabel(code: number | null | undefined): string {
  const table: Record<number, string> = { 1: '短信验证', 2: '邮箱验证', 3: '微信验证' }
  return code == null ? '—' : table[code] || '—'
}

/**
 * epoch 毫秒归一：后端 JacksonConfig 把 Long 序列化成字符串（防 JS 精度丢失），
 * 所以同一字段线上可能是 number、也可能是 "1796000000000"，空值/非法值统一返回 null。
 */
export function toEpochMs(value: number | string | null | undefined): number | null {
  if (value == null || value === '') return null
  const ms = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(ms) ? ms : null
}

/** 剩余天数：只把服务端截止时间换算成天数，向上取整，过期/空值返回 0（不推算 7 天窗口） */
export function remainDays(deadline: number | string | null | undefined, nowMs: number): number {
  const deadlineMs = toEpochMs(deadline)
  if (deadlineMs == null) return 0
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 86_400_000))
}
