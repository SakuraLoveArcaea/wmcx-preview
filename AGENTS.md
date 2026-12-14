# AGENTS.md

本檔案提供給所有協作開發者與 AI Agent，說明本專案的架構邊界、設計紅線與驗證指令。

## 專案架構（雙子專案）

- **`preview-api/`**：Web mai Chart X 無狀態純看譜預覽頁與 URL API。
  - `preview-api/preview/` 必須與上游 `susuy0725/web-mai-chart-x/preview/` **保持 100% 目錄與相對路徑相容**（`../Scripts/...`、`../Skin/...`、`../Sounds/...`），確保日後可直接複製進 WMCX Fork 發 PR 而零修改。
  - `preview-api/vendor/`（由 `.gitignore` 忽略）僅透過 `scripts/sync-wmcx-core.mjs` 以 Git sparse-checkout 抓取最小渲染核心（約 4.2 MB），**嚴禁將整個 WMCX repo 放進本資料夾**。
  - `preview-api/dist/`（由 `.gitignore` 忽略）為 `scripts/build-standalone.mjs` 產出的超輕量獨立部署靜態站（約 4.3 MB）。
- **`bookmarklet/`**：Mainote → WMCX Preview 跨裝置純書籤工具（不依賴任何瀏覽器擴充套件，需同時支援桌面與 iOS / iPadOS Safari）。

## 核心設計紅線（不可違反）

1. **`preview/` 必須 100% 無狀態（Stateless）**：
   - 嚴禁引入 `Scripts/helper.js`、`Scripts/indexDB.js`、`Scripts/audioManager.js` 或任何會觸發 `SimaiEditorDB`、`localStorage`、Google Drive 登入、歡迎彈窗的模組。
   - 僅允許引入純渲染與解碼模組：`Scripts/decode.js`、`Scripts/render/*`、`Scripts/core/{chartGeometry,skinConfig,noteScore,panelLayout,simaiLogicControler}.js`。
2. **手機優先（Mobile-First）與拇指人體工學**：
   - 水平迷你預覽軌道（`#miniPreviewDock`）必須固定於底部拇指易觸達區，且 `−` / `+` 縮放鍵須維持獨立大面積按鈕（不浮蓋在軌道畫布上）。
   - 手機橫屏（`orientation: landscape` & `max-height: 520px`）開啟代碼區時，代碼區置於右側上方，迷你預覽軌道仍須常駐右側最下方。
   - 窄視窗下禁止出現橫向捲動溢位（`scrollWidth <= innerWidth`）或畫布側邊 HUD 裁切。
3. **零外部 npm 依賴**：
   - 保持純 Node.js ESM（Node >= 18）與瀏覽器原生 API（`CompressionStream` / `DecompressionStream` / `Web Audio API` / `Canvas 2D`）。

## 常用驗證指令

```bash
# 同步最小 WMCX 渲染核心（初次或上游更新時）
npm --prefix preview-api run sync

# 語法檢查與單元測試
node --check preview-api/preview/api.js preview-api/preview/miniPreview.js preview-api/preview/codeFollow.js preview-api/preview/preview.js
npm --prefix preview-api test

# 打包輕量獨立站
npm --prefix preview-api run build

# 啟動本機開發伺服器 (http://127.0.0.1:4173/preview/)
npm --prefix preview-api run dev

# 書籤建置與跨子專案合約測試
npm --prefix bookmarklet run build
npm --prefix bookmarklet test
```
