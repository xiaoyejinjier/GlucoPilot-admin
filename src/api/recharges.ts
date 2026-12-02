import { get } from '@/utils/request'

/** 充值订单只读投影；金额单位为分，不包含付款链接或第三方账号。 */
export interface UserRechargeOrder {
  orderNo: string
  status: string
  amountCents: number | string
  currency: string
  createdAt: string | null
  paidAt: string | null
  creditedAt: string | null
  closedAt: string | null
  balanceAfterCents: number | string | null
}

/** 指定用户的充值状态与分页条件。 */
export interface RechargeQuery {
  pageNum: number
  pageSize: number
  status?: string
}

/** 统一分页响应中的充值列表，兼容后端将长整型总数序列化为字符串。 */
export interface RechargePage {
  records: UserRechargeOrder[]
  total: number | string
}

/** 只读取所选用户的记录；刷新不会触发主动查单或改变订单状态。 */
export function listUserRecharges(userId: string, query: RechargeQuery) {
  const params = new URLSearchParams({
    pageNum: String(query.pageNum),
    pageSize: String(query.pageSize)
  })
  if (query.status) params.set('status', query.status)
  return get<RechargePage>(
    `/admin/v1/users/${encodeURIComponent(userId)}/recharge-orders?${params}`
  )
}

/** 使用整数分格式化历史余额，null表示没有入账快照，不能显示为零元。 */
export function rechargeMoney(value: number | string | null | undefined): string {
  if (value == null || !/^\d+$/.test(String(value))) return '—'
  const cents = BigInt(String(value))
  return `¥${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

/** 未识别的状态保留原值，避免把未知交易错误标为已支付。 */
export function rechargeStatus(status: string): {
  label: string
  type: 'success' | 'warning' | 'info' | 'danger'
} {
  switch (status) {
    case 'PAID': return { label: '已支付', type: 'success' }
    case 'PENDING': return { label: '待支付', type: 'warning' }
    case 'CLOSED': return { label: '已关闭', type: 'info' }
    case 'REFUNDING': return { label: '退款中', type: 'warning' }
    case 'REFUNDED': return { label: '已退款', type: 'info' }
    default: return { label: status || '未知状态', type: 'info' }
  }
}
