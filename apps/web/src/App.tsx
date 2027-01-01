import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { ExploreLayout } from './app/ExploreLayout'
import { SyncLayout } from './app/SyncLayout'
import { WorkspaceLayout } from './app/WorkspaceLayout'

/**
 * `/` 探索；`/workspace` 整理；`/sync` 同步中心。
 */
export default function App() {
    return (
        <ConfigProvider locale={zhCN}>
            <BrowserRouter>
                <Routes>
                    <Route path="/" element={<ExploreLayout />} />
                    <Route path="/workspace" element={<WorkspaceLayout />} />
                    <Route path="/sync" element={<SyncLayout />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </BrowserRouter>
        </ConfigProvider>
    )
}