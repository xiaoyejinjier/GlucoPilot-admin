/**
 * 内容媒体（资讯配图 / 资讯视频）API；后端仍可能返回历史 banner，管理页会剔除。
 * 上传：凭证 → PUT（local 或 minio 同源代理）→ 登记。
 * 图：/api/v1/cms/images/{id}；视频：/api/v1/cms/videos/{id}。
 */
import { adminConfig } from '@/config'
import { del, get, post, request } from '@/utils/request'
import type { MediaBizType, MediaFile } from '@/types'

/** 后端 purpose（含历史 banner） */
export type CmsMediaPurpose = 'news' | 'banner' | 'news-video'
/** 管理端可上传/筛选的用途 */
export type CmsUploadPurpose = 'news' | 'news-video'

export interface CmsMediaItem {
  id: string
  purpose: CmsMediaPurpose
  fileUrl: string
  mimeType: string
  sizeBytes: number
  widthPx?: number
  heightPx?: number
  uploader?: string
  createdAt?: string
}

export interface CmsMediaOption {
  id: number
  label: string
  value: string
  displayUrl: string
}

/** 上传进度回调，percent 为 0–100 的整数。 */
export type UploadProgress = (percent: number) => void

export function displayMediaUrl(fileUrl: string): string {
  if (!fileUrl) return ''
  if (/^https?:\/\//i.test(fileUrl)) return fileUrl
  return `${adminConfig.baseUrl}${fileUrl.startsWith('/') ? fileUrl : `/${fileUrl}`}`
}

function purposeLabel(purpose: string): string {
  if (purpose === 'banner') return '轮播'
  if (purpose === 'news-video') return '资讯视频'
  return '资讯配图'
}

function toMediaFile(item: CmsMediaItem): MediaFile {
  return {
    id: Number(item.id),
    name: `${purposeLabel(item.purpose)} #${item.id}`,
    bizType: item.purpose,
    url: displayMediaUrl(item.fileUrl),
    fileUrl: item.fileUrl,
    size: Number(item.sizeBytes) || 0,
    mime: item.mimeType || 'image/jpeg',
    uploader: item.uploader || '',
    createdAt: item.createdAt || '',
    widthPx: item.widthPx,
    heightPx: item.heightPx
  }
}

function toOption(item: CmsMediaItem): CmsMediaOption {
  return {
    id: Number(item.id),
    label: `${purposeLabel(item.purpose)} #${item.id}`,
    value: item.fileUrl,
    displayUrl: displayMediaUrl(item.fileUrl)
  }
}

function resolveUploadUrl(uploadUrl: string): string {
  const localPath = new URL(uploadUrl, window.location.origin).pathname
  if (
    localPath.startsWith('/api/v1/media-files/local-uploads/') ||
    localPath.startsWith('/api/v1/media-files/minio-uploads/')
  ) {
    return `${adminConfig.baseUrl}${localPath}`
  }
  return uploadUrl
}

async function fetchItems(purpose?: CmsMediaPurpose | 'all'): Promise<CmsMediaItem[]> {
  if (adminConfig.useMock) return []
  const query = purpose && purpose !== 'all' ? `?purpose=${encodeURIComponent(purpose)}` : ''
  return (await get<CmsMediaItem[]>(`/admin/v1/cms-media${query}`)) || []
}

/** PUT 直传，用 XHR 以便上报上传进度（fetch 拿不到 request 的上传进度）。 */
function putWithProgress(
  url: string,
  file: File,
  timeoutMs: number,
  onProgress?: UploadProgress
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.timeout = timeoutMs
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.upload.onprogress = (event) => {
      if (onProgress && event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)))
      }
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100)
        resolve()
      } else {
        reject(new Error(`上传失败 (${xhr.status})，请重新选择`))
      }
    }
    xhr.onerror = () => reject(new Error('上传失败，请检查网络后重试'))
    xhr.ontimeout = () => reject(new Error('上传超时，请重新选择'))
    xhr.onabort = () => reject(new Error('上传已取消'))
    xhr.send(file)
  })
}

export const cmsMediaApi = {
  async list(purpose?: CmsMediaPurpose | 'all'): Promise<MediaFile[]> {
    return (await fetchItems(purpose)).map(toMediaFile)
  },

  async listOptions(purpose: CmsUploadPurpose): Promise<CmsMediaOption[]> {
    return (await fetchItems(purpose)).map(toOption)
  },

  /**
   * 上传 JPG/PNG（≤5MB）或 MP4（purpose=news-video，≤100MB）。
   * onProgress 仅覆盖对象直传阶段；随后的登记是轻量 JSON 请求。
   */
  async upload(file: File, purpose: CmsUploadPurpose, onProgress?: UploadProgress): Promise<CmsMediaOption> {
    if (adminConfig.useMock) throw new Error('上传内容媒体需要连接后端，请关闭演示模式')

    const isVideo = purpose === 'news-video'
    if (isVideo) {
      if (file.type !== 'video/mp4') throw new Error('请选择 MP4 视频')
      if (!file.size || file.size > 100 * 1024 * 1024) throw new Error('视频大小不能超过 100MB')
    } else {
      if (!['image/jpeg', 'image/png'].includes(file.type)) throw new Error('请选择 JPG 或 PNG 图片')
      if (!file.size || file.size > 5 * 1024 * 1024) throw new Error('图片大小不能超过 5MB')
    }

    const body = { purpose, bizType: 5, mimeType: file.type, sizeBytes: file.size }
    const credential = await post<{ uploadUrl: string; storageKey: string; expireIn: number }>(
      '/admin/v1/cms-media/upload-credentials',
      body
    )
    const uploadUrl = resolveUploadUrl(credential.uploadUrl)
    const timeoutMs = isVideo ? 300000 : 60000
    onProgress?.(0)
    await putWithProgress(uploadUrl, file, timeoutMs, onProgress)

    const idempotencyKey = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, '0')).join('')
    const saved = await request<CmsMediaItem>('/admin/v1/cms-media', {
      method: 'POST',
      headers: { 'X-Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...body, storageKey: credential.storageKey })
    })
    return toOption(saved)
  },

  async remove(id: number): Promise<void> {
    if (adminConfig.useMock) throw new Error('删除内容媒体需要连接后端，请关闭演示模式')
    await del(`/admin/v1/cms-media/${id}`)
  }
}

export type { MediaBizType }
