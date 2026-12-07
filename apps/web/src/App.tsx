import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { AppLayout } from './app/AppLayout'
import { SyncCenterPage } from './features/sync-center/SyncCenterPage'

/**
 * 应用根：antd 中文 + React Router。
 * `/` 工作区；`/sync` 同步中心（Dense table）。
 */
export default function App() {
    return (
        <ConfigProvider locale={zhCN}>
            <BrowserRouter>
                <Routes>
                    <Route path="/" element={<AppLayout />} />
                    <Route path="/sync" element={<SyncCenterPage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </BrowserRouter>
        </ConfigProvider>
    )
}
