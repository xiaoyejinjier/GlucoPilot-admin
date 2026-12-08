export interface AccessAccount { role: string; permissions?: string[]; menuPaths?: string[] }
/**
 * 医生端可进入的页面 → 需要的权限点。
 *
 * <p>`/ai/kb/reviews`（知识库审阅）不在 `/doctor-management` 下，但审阅的责任主体就是医生：
 * 后端 `KbReviewerGuard` 要求 ops 绑定 APPROVED 医生且不允许审自己提交的版本，路由守卫
 * `RuoYiAuthorizationService.visibleDoctorMenu` 也对该路径做了显式放行。三处必须一致，
 * 否则会出现"菜单看得见、点进去被弹回"或反之。</p>
 */
export const doctorPages: Record<string, string> = {
  '/doctor-management/workbench': 'doctor:workbench:view',
  '/doctor-management/consultations': 'doctor:consultation:manage',
  '/doctor-management/income': 'doctor:income:view',
  '/doctor-management/knowledge': 'ai:kb:view',
  '/ai/kb/reviews': 'ai:kb:admin'
}
export function doctorPageAllowed(account: AccessAccount | null, path: string): boolean {
  return !!account && account.role === 'doctor' && !!doctorPages[path]
    && !!account.permissions?.includes(doctorPages[path]) && !!account.menuPaths?.includes(path)
}
export function landingPath(account: AccessAccount | null): string {
  return account?.role === 'doctor' ? Object.keys(doctorPages).find(path => doctorPageAllowed(account, path)) || '/no-access' : '/dashboard'
}
