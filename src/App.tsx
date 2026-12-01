import { useState, useCallback, useEffect } from 'react';
import { RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import LoginPage from './components/LoginPage';
import { login, restoreSession, loadSession, loadSavedAccount, clearSession, type Account } from './data/auth';
import { setUnauthorizedHandler, ApiError } from './data/api';
import { initSiteImages } from './data/siteImages';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import DirectDashboardPage from './components/DirectDashboardPage';
import StudentHistoryPage from './components/StudentHistoryPage';
import FranchiseDashboardPage, { FranchiseLoading, FranchiseError } from './components/FranchiseDashboardPage';
import TrainingPlatformPage from './components/TrainingPlatformPage';
import { fetchFranchiseData, fetchSheetData, clearSheetCache, clearPersistedSheets, warmSheetCache, setSheetsChangedHandler, type FranchiseData } from './data/sheetData';
import { fetchDirectData, fetchTrainingCourses } from './data/directData';
import { useCachedData, invalidateAll, clearStore, prefetch } from './data/swrCache';
import type { PageId } from './types';

const COPYRIGHT_NOTICE = '《聯發國際餐飲事業股份有限公司著作權所有，侵害必究，機密資料禁止外流》';
const INTERNAL_NOTICE = '數據供內部訓練管理使用';

type ToastState =
  | { visible: false }
  | { visible: true; type: 'loading'; message: string }
  | { visible: true; type: 'success'; message: string }
  | { visible: true; type: 'error'; message: string };

export default function App() {
  // 重新整理時先用上次記住的身分直接顯示畫面，不必等後端確認
  const [account, setAccount] = useState<Account | null>(() => {
    const saved = loadSavedAccount();
    if (saved) warmSheetCache();
    else clearPersistedSheets();
    return saved;
  });

  useEffect(() => {
    initSiteImages();
  }, []);

  // 同一個瀏覽分頁內重新整理時，用已記住的憑證還原登入（權限以試算表最新內容為準）
  useEffect(() => {
    if (!loadSession()) return;
    restoreSession()
      .then((acc) => {
        if (acc) {
          setAccount((prev) =>
            prev && prev.role === acc.role && prev.pages.join() === acc.pages.join() ? prev : acc
          );
        } else {
          clearSession();
          clearSheetCache();
          clearStore();
          setAccount(null);
        }
      })
      .catch((e) => {
        // 憑證失效時會由 unauthorized handler 登出；單純網路不穩則保留目前畫面
        if (!(e instanceof ApiError) || e.code === 'auth') return;
      });
  }, []);

  // 憑證過期或密碼被更換時，自動回到登入頁
  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSession();
      clearSheetCache();
      clearStore();
      setAccount(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const handleLogin = useCallback(async (pw: string): Promise<string | null> => {
    try {
      const acc = await login(pw);
      if (!acc) return '密碼錯誤，請再試一次';
      setAccount(acc);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : '無法登入，請稍後再試';
    }
  }, []);

  const handleLogout = useCallback(() => {
    clearSession();
    clearSheetCache();
    clearStore();
    setAccount(null);
  }, []);

  if (!account) return <LoginPage onSubmit={handleLogin} />;
  return <Main account={account} onLogout={handleLogout} />;
}

function FranchiseGate() {
  const { data, loading, error } = useCachedData<FranchiseData>('franchise-data', fetchFranchiseData);
  if (loading && !data) return <FranchiseLoading />;
  if (error && !data) return <FranchiseError message={error} />;
  return data ? <FranchiseDashboardPage data={data} /> : null;
}

function Main({ account, onLogout }: { account: Account; onLogout: () => void }) {
  const allPages: PageId[] = ['training', 'direct', 'franchise', 'student'];
  const allowed = allPages.filter((p) => account.pages.includes(p));
  const [pageState, setPage] = useState<PageId>(allowed[0] ?? 'training');
  const page: PageId = allowed.includes(pageState) ? pageState : allowed[0] ?? 'training';
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState<ToastState>({ visible: false });

  // 登入後先載入「目前要看的頁面」，載入完成（或最多等 4 秒）後，再在背景預先載入其他有權限的頁面，
  // 避免一開始就同時要所有頁面的資料而拖慢第一個畫面。
  useEffect(() => {
    const jobs: Record<PageId, () => Promise<unknown>> = {
      training: () => prefetch('training-courses', fetchTrainingCourses),
      direct: () => prefetch('direct-data', fetchDirectData),
      franchise: () => prefetch('franchise-data', fetchFranchiseData),
      student: () => Promise.all([prefetch('sheet-data', fetchSheetData), prefetch('direct-data', fetchDirectData)]),
    };
    const first = account.pages.includes(allowed[0]) ? allowed[0] : undefined;
    if (!first) return;
    let cancelled = false;
    const wait = Promise.race([jobs[first](), new Promise((r) => setTimeout(r, 4000))]);
    void wait.then(() => {
      if (cancelled) return;
      for (const p of allowed) if (p !== first) void jobs[p]();
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  // 背景更新發現試算表內容有變動時，自動重新計算畫面
  useEffect(() => {
    setSheetsChangedHandler(() => void invalidateAll());
    return () => setSheetsChangedHandler(null);
  }, []);

  const handleRefresh = useCallback(() => {
    clearSheetCache(); // 略過本機與後端的暫存，直接讀試算表最新內容
    setToast({ visible: true, type: 'loading', message: '正在重新抓取所有分頁最新資料...' });
    invalidateAll()
      .then((ok) => {
        if (ok) {
          setToast({ visible: true, type: 'success', message: '數據已更新完成，所有分頁皆已同步最新資料' });
        } else {
          setToast({ visible: true, type: 'error', message: '部分分頁更新失敗，請稍後再試' });
        }
        setTimeout(() => setToast({ visible: false }), 3500);
      })
      .catch(() => {
        setToast({ visible: true, type: 'error', message: '資料更新失敗，請檢查網路連線後再試' });
        setTimeout(() => setToast({ visible: false }), 3500);
      });
  }, []);

  const notice = page === 'training' ? COPYRIGHT_NOTICE : INTERNAL_NOTICE;

  return (
    <div className="min-h-screen bg-[#f5f8f6] flex">
      <Sidebar
        current={page}
        onChange={setPage}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        allowed={allowed}
        role={account.role}
        onLogout={onLogout}
        onRefresh={handleRefresh}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          notice={notice}
          onMenuClick={() => setSidebarOpen(true)}
        />
        <main className="flex-1 p-4 md:p-7 overflow-x-hidden">
          <div key={page} className="animate-fade-in">
            {allowed.length === 0 && (
              <p className="text-center text-forest-600 py-20">此帳號尚未開放任何頁面，請聯絡管理員。</p>
            )}
            {allowed.includes('direct') && page === 'direct' && (
              <DirectDashboardPage />
            )}
            {allowed.includes('franchise') && page === 'franchise' && <FranchiseGate />}
            {allowed.includes('training') && page === 'training' && <TrainingPlatformPage />}
            {allowed.includes('student') && page === 'student' && <StudentHistoryPage />}
          </div>
        </main>
      </div>

      {/* Toast 通知 */}
      {toast.visible && (
        <div className="fixed bottom-6 right-6 z-50 animate-fade-in">
          <div
            className={`flex items-center gap-3 px-5 py-3.5 rounded-2xl shadow-cardHover border ${
              toast.type === 'loading'
                ? 'bg-white border-forest-100'
                : toast.type === 'success'
                ? 'bg-white border-mint-200'
                : 'bg-white border-red-200'
            }`}
          >
            {toast.type === 'loading' && (
              <RefreshCw className="w-5 h-5 text-forest-500 animate-spin" />
            )}
            {toast.type === 'success' && (
              <CheckCircle2 className="w-5 h-5 text-mint-500" />
            )}
            {toast.type === 'error' && (
              <AlertCircle className="w-5 h-5 text-red-500" />
            )}
            <span
              className={`text-sm font-medium ${
                toast.type === 'error' ? 'text-red-600' : 'text-forest-700'
              }`}
            >
              {toast.message}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

// (removed unused import guard)
