import { Button, Layout, Space, Typography } from 'antd'
import { Link } from 'react-router-dom'

import { BiliQrLoginModal } from '../features/auth/BiliQrLoginModal'
import { useBiliAuthShell } from '../features/auth/useBiliAuthShell'
import { InitializationEntry } from '../features/initialization/InitializationEntry'
import { useInitializationGate } from '../features/initialization/useInitializationGate'
import { WorkspacePage } from '../features/workspace/WorkspacePage'

const { Header, Content } = Layout

const shellStyle = { height: '100vh' }
const headerStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between' }
const titleStyle = { color: '#fff', margin: 0 }
const contentStyle = { overflow: 'hidden' }
const authBadStyle = { color: '#ff4d4f', fontSize: 18 }

/**
 * 应用外壳：顶部标题 + 内容区。
 * 首页先走初始化入口裁判：从冷启动导入、关键收藏夹、说明录入一路串到工作区，
 * 这样首次使用与日常整理共用同一个壳，但状态分流仍只收口在这一层。
 */
export function AppLayout() {
    const gate = useInitializationGate()
    const auth = useBiliAuthShell()

    return (
        <Layout style={shellStyle}>
            <Header style={headerStyle}>
                <Typography.Title level={4} style={titleStyle}>
                    视频收藏后台
                </Typography.Title>
                <Space size={8}>
                    {import.meta.env.DEV && (
                        <Link to="/prototype/sync-center?variant=A">
                            <Button size="small">同步中心(原型)</Button>
                        </Link>
                    )}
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
            <Content style={contentStyle}>
                {gate.phase === 'workspace' ? <WorkspacePage /> : <InitializationEntry gate={gate} />}
            </Content>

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