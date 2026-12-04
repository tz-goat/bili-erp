import { request } from './client'

export type BiliAuthPhase = 'idle' | 'waiting' | 'scanned' | 'expired' | 'mismatch' | 'confirmed'

export type BiliAuthStatus = {
    locked: boolean
    phase: BiliAuthPhase
    mid: string | null
    updatedAt: string | null
}

export function fetchBiliAuthStatus() {
    return request<BiliAuthStatus>('/api/bili-auth')
}

export function startBiliQrLogin() {
    return request<{ imageDataUrl: string }>('/api/bili-auth/qrcode', { method: 'POST' })
}
