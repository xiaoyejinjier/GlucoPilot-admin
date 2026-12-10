import { get, put, request } from '@/utils/request'
/** 求助管理仅编辑患者发布内容，状态、接诊医生和费用由业务流程维护。 */
export interface ConsultationRequest {
  id: string
  patientId: string
  patientName: string
  title: string
  topic: string
  topicName: string
  status: string
  doctorUserId: string | null
  anonymous: boolean
  version: string | number
  createdAt: string
  symptoms: string
  glucoseNote: string
  medicationNote: string
}
export interface ConsultationEdit {
  title: string
  topic: string
  symptoms: string
  glucoseNote: string
  medicationNote: string
  anonymous: boolean
  imageMediaIds: string[]
  version: string | number
}
export interface ConsultationRequestDetail {
  request: ConsultationRequest
  imageMediaIds: string[]
}
export const consultationRequests = {
  page: (status: string, keyword: string, pageNum: number, pageSize: number) =>
    get<{
      records: ConsultationRequest[]
      total: string | number
    }>(
      `/admin/v1/consultations?${new URLSearchParams({ status, keyword, pageNum: String(pageNum), pageSize: String(pageSize) })}`
    ),
  detail: (id: string) =>
    get<ConsultationRequestDetail>(`/admin/v1/consultations/${encodeURIComponent(id)}`),
  topics: () =>
    get<
      {
        code: string
        name: string
      }[]
    >('/admin/v1/consultations/topics'),
  update: (id: string, form: ConsultationEdit) =>
    put<ConsultationRequestDetail>(`/admin/v1/consultations/${encodeURIComponent(id)}`, form),
  remove: (id: string, version: string | number) =>
    request<void>(`/admin/v1/consultations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({ version })
    })
}
