import { Alert, Button, Modal, Space, Spin, Typography } from 'antd'
import type { CSSProperties } from 'react'

import type { BiliAuthPhase } from '../../api/bili-auth'

type BiliQrLoginModalProps = {
    open: boolean
    phase: BiliAuthPhase
    locked: boolean
    mid: string | null
    imageDataUrl: string | null
    loading: boolean
    error: string | null
    onClose: () => void
    onRefresh: () => void
}

const qrBoxStyle: CSSProperties = {
    position: 'relative',
    width: 220,
    height: 220,
    margin: '0 auto',
    borderRadius: 8,
    overflow: 'hidden',
    border: '1px solid #f0f0f0',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: '#fff'
}

const qrOverlayStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    background: 'rgba(255, 255, 255, 0.88)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 16,
    textAlign: 'center'
}

export function BiliQrLoginModal({
    open,
    phase,
    locked,
    mid,
    imageDataUrl,
    loading,
    error,
    onClose,
    onRefresh
}: BiliQrLoginModalProps) {
    return (
        <Modal
            title="更新 B 站登录"
            open={open}
            onCancel={onClose}
            footer={null}
            destroyOnHidden
            width={400}
        >
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
                {locked && <Alert type="warning" showIcon message="当前无法请求 B 站，请扫码后再试导入或同步。" />}
                {error && <Alert type="error" showIcon message={error} />}

                <QrImageBody
                    loading={loading}
                    phase={phase}
                    imageDataUrl={imageDataUrl}
                    onRefresh={onRefresh}
                />

                <StatusBanner phase={phase} locked={locked} mid={mid} />

                {(phase === 'expired' || phase === 'mismatch' || (!loading && !imageDataUrl)) && (
                    <Button type="primary" block loading={loading} onClick={onRefresh}>
                        {phase === 'expired' ? '刷新二维码' : '重新获取二维码'}
                    </Button>
                )}
            </Space>
        </Modal>
    )
}

function QrImageBody({
    loading,
    phase,
    imageDataUrl,
    onRefresh
}: {
    loading: boolean
    phase: BiliAuthPhase
    imageDataUrl: string | null
    onRefresh: () => void
}) {
    const showOverlay =
        !loading &&
        Boolean(imageDataUrl) &&
        (phase === 'scanned' || phase === 'expired' || phase === 'mismatch' || phase === 'confirmed')

    return (
        <div style={qrBoxStyle}>
            {loading && !imageDataUrl ? (
                <Spin tip="生成二维码中…" />
            ) : imageDataUrl ? (
                <>
                    <img
                        src={imageDataUrl}
                        alt="B站登录二维码"
                        style={{
                            width: 220,
                            height: 220,
                            display: 'block',
                            opacity: showOverlay ? 0.25 : 1
                        }}
                    />
                    {showOverlay && (
                        <div style={qrOverlayStyle}>
                            {phase === 'scanned' && (
                                <>
                                    <Spin />
                                    <Typography.Text strong>已扫码</Typography.Text>
                                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                        请在手机端点击「确认登录」
                                    </Typography.Text>
                                </>
                            )}
                            {phase === 'expired' && (
                                <>
                                    <Typography.Text strong>二维码已过期</Typography.Text>
                                    <Button type="primary" size="small" onClick={onRefresh}>
                                        刷新二维码
                                    </Button>
                                </>
                            )}
                            {phase === 'mismatch' && (
                                <>
                                    <Typography.Text strong type="danger">
                                        账号不一致
                                    </Typography.Text>
                                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                        请使用配置的账号重新扫码
                                    </Typography.Text>
                                </>
                            )}
                            {phase === 'confirmed' && (
                                <>
                                    <Typography.Text strong style={{ color: '#52c41a', fontSize: 16 }}>
                                        登录已更新
                                    </Typography.Text>
                                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                        窗口即将自动关闭…
                                    </Typography.Text>
                                </>
                            )}
                        </div>
                    )}
                </>
            ) : (
                <Typography.Text type="secondary">暂无二维码</Typography.Text>
            )}
        </div>
    )
}

function StatusBanner({ phase, locked, mid }: { phase: BiliAuthPhase; locked: boolean; mid: string | null }) {
    if (phase === 'confirmed') {
        return (
            <Alert
                type="success"
                showIcon
                message={mid ? `登录态已更新（UID ${mid}）` : '登录态已更新'}
            />
        )
    }

    if (phase === 'scanned') {
        return <Alert type="info" showIcon message="已检测到扫码，请在手机端确认登录…" />
    }

    if (phase === 'mismatch') {
        return (
            <Alert
                type="error"
                showIcon
                message="扫码账号与当前配置的 BILI_MID 不一致，未写入凭据，请换号重扫。"
            />
        )
    }

    if (phase === 'expired') {
        return <Alert type="warning" showIcon message="二维码已过期，请点击刷新重新获取。" />
    }

    return (
        <Typography.Text type="secondary" style={{ display: 'block', textAlign: 'center' }}>
            {locked
                ? '请使用哔哩哔哩 App 扫码完成登录'
                : '使用哔哩哔哩 App 扫码更新登录态；取消后仍沿用旧凭据'}
        </Typography.Text>
    )
}
