import { Button, Layout, Space, Typography } from 'antd'
import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'

import { BiliQrLoginModal } from '../features/auth/BiliQrLoginModal'
import type { useBiliAuthShell } from '../features/auth/useBiliAuthShell'

type BiliAuthShell = ReturnType<typeof useBiliAuthShell>

const { Header, Content } = Layout

const shellStyle = { height: '100vh' }
const headerStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between' }
const titleStyle = { color: '#fff', margin: 0 }
const contentStyle = {
    overflow: 'hidden',
    flex: 1,
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column'
} as const
const authBadStyle = { color: '#ff4d4f', fontSize: 18 }

type AppShellProps = {
    active: 'explore' | 'workspace' | 'sync'
    auth: BiliAuthShell
    children: ReactNode
}

export function AppShell({ active, auth, children }: AppShellProps) {
    return (
        <Layout style={shellStyle}>
            <Header style={headerStyle}>
                <Typography.Title level={4} style={titleStyle}>
                    视频收藏后台
                </Typography.Title>
                <Space size={8} wrap>
                    <Link to="/">
                        <Button size="small" type={active === 'explore' ? 'primary' : 'default'}>
                            探索
                        </Button>
                    </Link>
                    <Link to="/workspace">
                        <Button size="small" type={active === 'workspace' ? 'primary' : 'default'}>
                            工作区
                        </Button>
                    </Link>
                    <Link to="/sync">
                        <Button size="small" type={active === 'sync' ? 'primary' : 'default'}>
                            同步中心
                        </Button>
                    </Link>
                    <Button size="small" onClick={() => void auth.openLoginModal()}>
                        更新登录
                    </Button>
                    {auth.status.locked && (
                        <Button type="text" aria-label="B站登录已失效" onClick={() => void auth.openLoginModal()}>
                            <span style={authBadStyle}>✕</span>
                        </Button>
                    )}
                </Space>
            </Header>
            <Content style={contentStyle}>{children}</Content>

            <BiliQrLoginModal
                open={auth.modalOpen}
                phase={auth.status.phase}
                locked={auth.status.locked}
                mid={auth.status.mid}
                imageDataUrl={auth.imageDataUrl}
                loading={auth.loading}
                error={auth.error}
                onClose={auth.handleCloseModal}
                onRefresh={() => void auth.handleRefreshQr()}
            />
        </Layout>
    )
}