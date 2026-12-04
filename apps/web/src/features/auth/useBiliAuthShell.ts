import { useCallback, useEffect, useRef, useState } from 'react'
import { message } from 'antd'

import { fetchBiliAuthStatus, startBiliQrLogin, type BiliAuthStatus } from '../../api/bili-auth'
import { onBiliAuthRequired } from '../../api/client'

const IDLE_POLL_MS = 2000
const ACTIVE_POLL_MS = 1200
const CLOSE_AFTER_CONFIRM_MS = 1200

/**
 * 顶栏认证态 + 扫码弹窗；初始化与工作区共用。
 */
export function useBiliAuthShell() {
    const [status, setStatus] = useState<BiliAuthStatus>({
        locked: false,
        phase: 'idle',
        mid: null,
        updatedAt: null
    })
    const [modalOpen, setModalOpen] = useState(false)
    const [imageDataUrl, setImageDataUrl] = useState<string | null>(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const wasLockedRef = useRef(false)
    const awaitingConfirmRef = useRef(false)
    const closeTimerRef = useRef<number | null>(null)

    const clearCloseTimer = useCallback(() => {
        if (closeTimerRef.current != null) {
            window.clearTimeout(closeTimerRef.current)
            closeTimerRef.current = null
        }
    }, [])

    const refreshStatus = useCallback(async () => {
        try {
            const next = await fetchBiliAuthStatus()
            setStatus(next)

            // 仅在首次发现锁定（未锁 -> 锁定）时自动弹一次；手动关弹窗后留红叉，不再每 2s 重弹
            if (next.locked && !wasLockedRef.current) {
                setModalOpen(true)
            }
            wasLockedRef.current = next.locked

            if (awaitingConfirmRef.current && next.phase === 'confirmed' && !next.locked) {
                awaitingConfirmRef.current = false
                message.success(next.mid ? `B 站登录已更新（UID ${next.mid}）` : 'B 站登录已更新')
                clearCloseTimer()
                closeTimerRef.current = window.setTimeout(() => {
                    setModalOpen(false)
                    setImageDataUrl(null)
                    closeTimerRef.current = null
                }, CLOSE_AFTER_CONFIRM_MS)
            }
        } catch {
            // 状态轮询失败不打断主界面
        }
    }, [clearCloseTimer])

    const loadQr = useCallback(async () => {
        clearCloseTimer()
        setLoading(true)
        setError(null)
        setImageDataUrl(null)
        awaitingConfirmRef.current = false

        try {
            const result = await startBiliQrLogin()
            setImageDataUrl(result.imageDataUrl)
            awaitingConfirmRef.current = true
            setStatus((prev) => ({ ...prev, phase: 'waiting' }))
            await refreshStatus()
        } catch (err) {
            setError(err instanceof Error ? err.message : '获取二维码失败')
        } finally {
            setLoading(false)
        }
    }, [clearCloseTimer, refreshStatus])

    const openLoginModal = useCallback(() => {
        setModalOpen(true)
    }, [])

    useEffect(() => {
        void refreshStatus()

        const pollTimer = window.setInterval(
            () => {
                void refreshStatus()
            },
            modalOpen ? ACTIVE_POLL_MS : IDLE_POLL_MS
        )

        return () => window.clearInterval(pollTimer)
    }, [modalOpen, refreshStatus])

    useEffect(() => {
        return onBiliAuthRequired(() => {
            wasLockedRef.current = true
            setModalOpen(true)
            void refreshStatus()
        })
    }, [refreshStatus])

    useEffect(() => {
        if (!modalOpen) {
            return
        }

        void loadQr()
    }, [modalOpen, loadQr])

    useEffect(() => {
        return () => clearCloseTimer()
    }, [clearCloseTimer])

    const handleRefreshQr = useCallback(async () => {
        await loadQr()
    }, [loadQr])

    const handleCloseModal = useCallback(() => {
        clearCloseTimer()
        awaitingConfirmRef.current = false
        setModalOpen(false)
    }, [clearCloseTimer])

    return {
        status,
        modalOpen,
        imageDataUrl,
        loading,
        error,
        openLoginModal,
        handleRefreshQr,
        handleCloseModal
    }
}
