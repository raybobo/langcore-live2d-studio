import React, { lazy, Suspense, useState } from 'react';
import { Box } from 'lucide-react';
import { useI18n, type Locale } from '../i18n/translations';

// The panel, its copy and the Meshy client load only when the user opens it.
const Meshy3DExportDialog = lazy(() => import('./Meshy3DExportDialog'));

const BUTTON_TITLE: Record<Locale, string> = {
  en: 'Optional 3D export with your own Meshy API key: image-to-3D, auto-rig, GLB download',
  'zh-CN': '可选的 3D 导出（用你自己的 Meshy API Key）：图生 3D、自动绑骨、下载 GLB',
  'zh-TW': '可選的 3D 匯出（用你自己的 Meshy API Key）：圖生 3D、自動綁骨、下載 GLB',
  ja: '任意の 3D 書き出し（自分の Meshy API キーを使用）：画像から 3D、自動リギング、GLB ダウンロード',
  ko: '선택형 3D 내보내기(내 Meshy API 키 사용): 이미지→3D, 자동 리깅, GLB 다운로드',
};

/** Entry point for the optional, bring-your-own-key Meshy 3D export. Owns its own dialog state. */
export const Meshy3DExportButton: React.FC = () => {
  const { locale } = useI18n();
  const title = BUTTON_TITLE[locale];
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-tooltip={title}
        aria-label={title}
        className="md3-interactive flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer"
        style={{
          background: 'var(--md-sys-color-surface-container-high)',
          color: 'var(--md-sys-color-on-surface)',
        }}
      >
        <Box className="w-3 h-3" />
        <span>3D</span>
      </button>
      {open && (
        <Suspense fallback={null}>
          <Meshy3DExportDialog onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
};
