import { Button, Layout, Space, Typography } from 'antd'
import { Link, useSearchParams } from 'react-router-dom'

import { PrototypeSwitcher } from './PrototypeSwitcher'
import { VariantADenseTable, VARIANT_A_NAME } from './VariantADenseTable'
import { VariantBFeed, VARIANT_B_NAME } from './VariantBFeed'
import { VariantCMasterDetail, VARIANT_C_NAME } from './VariantCMasterDetail'

const { Header, Content } = Layout

const VARIANTS = [
    { key: 'A', name: VARIANT_A_NAME },
    { key: 'B', name: VARIANT_B_NAME },
    { key: 'C', name: VARIANT_C_NAME }
] as const

const shellStyle = { height: '100vh' } as const
const headerStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between'
} as const
const titleStyle = { color: '#fff', margin: 0 } as const
const contentStyle = { overflow: 'auto', background: '#fff' } as const
const bannerStyle = {
    padding: '8px 16px',
    background: '#fff7e6',
    borderBottom: '1px solid #ffd591',
    fontSize: 13
} as const

/**
 * PROTOTYPE ONLY — 同步中心 UI 试验页。
 * Question: 三个单列表变体（密表 / 动态流 / 主从），哪个更符合预期？
 * Open: /prototype/sync-center?variant=A|B|C
 */
export function PrototypeSyncCenterPage() {
    const [params] = useSearchParams()
    const variant = params.get('variant') ?? 'A'

    return (
        <Layout style={shellStyle}>
            <Header style={headerStyle}>
                <Typography.Title level={4} style={titleStyle}>
                    视频收藏后台
                </Typography.Title>
                <Space>
                    <Link to="/">
                        <Button size="small">回工作区</Button>
                    </Link>
                </Space>
            </Header>
            <div style={bannerStyle}>
                PROTOTYPE · 同步中心 UI · 无真实写回 · 用底部条或 ← → 切换变体
            </div>
            <Content style={contentStyle}>
                {variant === 'B' ? (
                    <VariantBFeed />
                ) : variant === 'C' ? (
                    <VariantCMasterDetail />
                ) : (
                    <VariantADenseTable />
                )}
            </Content>
            <PrototypeSwitcher variants={[...VARIANTS]} />
        </Layout>
    )
}
