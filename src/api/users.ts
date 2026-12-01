/**
 * C 端用户详情出参（GET /admin/v1/users/{id}）。
 * 注销字段与列表共用同一 DTO：cancelReasonCode / cancelVerifyChannel 仅活跃凭据有值，
 * cancelExecutedAt 仅已注销(3)账号有值。
 */
export interface UserDetail {
  id: string
  username: string
  nickname: string
  avatarText: string
  phone: string | null
  phoneMasked: string | null
  age: number | null
  diabetesTypeText: string
  accountStatus: number
  registeredAt: string | null
  lastActiveAt: string | null
  recordCount: number
  mealCount: number
  complianceRate: number
  /** 注销申请时间（ISO） */
  cancelApplyTime: string | null
  /** 可恢复截止时间 epoch ms */
  cancelDeadlineAt: number | null
  /** Worker 可清理时间 epoch ms */
  cancelPurgeEligibleAt: number | null
  cancelRecoverable: boolean | null
  cancelPurgeOverdue: boolean | null
  /** 恢复后的账号状态：0 禁用 / 1 正常 */
  recoverToStatus: number | null
  cancelReasonCode: number | null
  cancelVerifyChannel: number | null
  /** 注销执行完成时间（ISO）；仅已注销账号有值 */
  cancelExecutedAt: string | null
}
