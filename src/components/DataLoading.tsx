import { Loader2 } from 'lucide-react';

// 所有頁面載入資料時共用的提示
export default function DataLoading() {
  return (
    <div className="flex items-center justify-center py-24 text-forest-600" role="status" aria-live="polite">
      <Loader2 className="w-6 h-6 animate-spin mr-2" />
      <span className="text-sm font-medium">資料載入中…</span>
    </div>
  );
}
