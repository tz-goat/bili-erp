import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { AppLayout } from './app/AppLayout'
import { PrototypeSyncCenterPage } from './features/sync-center/prototype/PrototypeSyncCenterPage'

/**
 * 应用根：注入 antd 中文 + 路由。
 * `/prototype/sync-center` 是抛弃式 UI 原型，正式同步中心定稿后再换真页面。
 */
export default function App() {
    return (
        <ConfigProvider locale={zhCN}>
            <BrowserRouter>
                <Routes>
                    <Route path="/" element={<AppLayout />} />
                    <Route path="/prototype/sync-center" element={<PrototypeSyncCenterPage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </BrowserRouter>
        </ConfigProvider>
    )
}
