# wmcx-preview

> **聲明**：本專案為開源專案 **[Web mai Chart X (`susuy0725/web-mai-chart-x`)](https://github.com/susuy0725/web-mai-chart-x)** 的輕量延伸作品（Derivative / Extension Project），核心譜面解碼、圓盤渲染與貼圖／音效素材皆來自上游 **Web mai Chart X**（其素材亦源自開源社群 [MajdataView](https://github.com/LingFeng-bbben/MajdataView) 與 [MajdataViewX](https://github.com/re-poem/MajdataViewX)），並完整保留上游授權條款。

本專案提供 **無狀態、手機優先** 的 Web mai Chart X 純看譜預覽頁與 URL API（`/preview/`），以及搭配 `mai-notes.com` 使用的 **跨裝置 1-Click 純書籤（免裝任何瀏覽器擴充套件，支援桌面與 iOS / iPadOS Safari）**。

---

## 線上連結
- **純看譜預覽頁**：https://sakuralovearcaea.github.io/wmcx-preview/preview/
- **書籤安裝頁（拖曳 / 一鍵複製）**：https://sakuralovearcaea.github.io/wmcx-preview/bookmarklet.html

---

## 使用說明（一般使用者）

### 1. 安裝書籤
- **桌面瀏覽器（Chrome / Edge / Safari / Firefox）**：
  1. 開啟 [書籤安裝頁](https://sakuralovearcaea.github.io/wmcx-preview/bookmarklet.html)。
  2. 將藍色的 **「WMCX 看譜 (Mainote)」** 按鈕直接拖曳到瀏覽器書籤列即可。
- **iPhone / iPad（iOS / iPadOS Safari）**：
  1. 開啟 [書籤安裝頁](https://sakuralovearcaea.github.io/wmcx-preview/bookmarklet.html)，點擊 **「複製書籤程式碼」**。
  2. 在 Safari 將任意網頁加入書籤（名稱可設為 `WMCX 看譜`）。
  3. 打開書籤列表 → 點右下角「編輯」→ 點剛剛建的書籤 → 把「網址」欄位清空並貼上複製好的 `javascript:...` 程式碼 → 完成。

### 2. 一鍵看譜
1. 在瀏覽器開啟 `mai-notes.com` 並點進任一首曲目的譜面頁面（`/player/...` 或 `/edit`）。
2. 點擊書籤列的 **「WMCX 看譜」**（iOS Safari 請點網址列或書籤圖示執行該書籤）。
3. 瀏覽器會自動在**新分頁**開啟無狀態預覽頁並載入該譜面（完全不寫入任何專案、帳號或本地資料庫）。

### 3. 預覽頁操作功能
- **底部水平迷你預覽軌道**：左右拖動即可快速大跳／精細捲動時間；右側獨立大按鈕 `−` / `+` 可縮放軌道密度。
- **跟隨高亮代碼區**：點擊右上角 **`代碼`** 可自由展開／收合，播放時自動高亮並居中跟隨，點擊代碼中任一段音符可直接跳轉時間。
- **三段音效切換**：按鈕依序切換 **`僅答音`**（預設，純粹的塔塔聲 Answer 音）→ **`全音效`**（完整 WMCX 判定／Break／Ex／Slide／Touch／煙火音效）→ **`靜音`**。
- **其他控制**：播放／暫停（`Space`）、`−2s` / `+2s`（`←` / `→`）、回到開頭（`R`）、倍速（`0.25x–2.0x`）、流速（Hi-Speed）、觸控感應區顯示。

---

## 專案結構（雙子專案）

```text
.
├── preview-api/                # 子專案 1：WMCX 無狀態 /preview/ 純看譜頁與 URL API
│   ├── preview/                # 與 WMCX repo 100% 同結構（可直接複製進 WMCX Fork 發 PR）
│   ├── scripts/
│   │   ├── sync-wmcx-core.mjs  # Git sparse-checkout 只抓最小渲染核心至 vendor/
│   │   ├── dev.mjs             # 本機／區網預覽開發伺服器 (0.0.0.0:4173)
│   │   └── build-standalone.mjs# 打包輕量獨立靜態站至 dist/
│   └── test/                   # URL API 自動化測試
├── bookmarklet/                # 子專案 2：Mainote 1-Click 純書籤
│   ├── src/bookmarklet.js      # 未壓縮書籤原始碼
│   ├── scripts/build.mjs       # 零依賴建置腳本（正式版／本地版＋安裝頁）
│   ├── dist/                   # 建置產物
│   └── test/                   # 跨子專案合約測試
├── docs/DEPLOY_AND_PR.md       # 自行輕量部署與向上游發 PR 完整步驟
└── .github/workflows/deploy-preview.yml
```

---

## `/preview/` URL API 規格

- **無狀態保證**：不讀寫 `IndexedDB`（`SimaiEditorDB`）、不寫入 `localStorage`、不觸發帳號／Google Drive／外掛。
- **壓縮格式（主力）**：
  `/preview/#import=<base64url(deflate-raw(JSON))>`（亦相容 `gzip` 與未壓縮 UTF-8 JSON）
- **純文字除錯格式**：
  `/preview/#simai=<urlencoded>&title=<曲名>&diff=<難度>&lv=<等級>`
- **可選控制參數**（Hash 或 Query 皆可）：
  - `speed`：播放倍速（`0.25` ~ `2.0`，預設 `1.0`）
  - `hs`：音符流速（`1.0` ~ `12.0`，預設 `6.5`）
  - `t`：起始時間秒數（預設 `0`）
  - `sfx`：`answer`（預設）／`all`／`off`
  - `sensor`：`1` / `true` 顯示觸控感應區
  - `code`：`1` / `true` 預設展開跟隨高亮代碼區

---

## 開發指令

```bash
# 同步最小 WMCX 渲染核心
npm --prefix preview-api run sync

# 啟動本機／區網預覽伺服器 (http://127.0.0.1:4173/preview/)
npm --prefix preview-api run dev

# 打包輕量獨立站 -> preview-api/dist/
npm --prefix preview-api run build

# 建置書籤與安裝頁 -> bookmarklet/dist/
npm --prefix bookmarklet run build

# 執行雙子專案測試
npm --prefix preview-api test
npm --prefix bookmarklet test
```

更多自行部署與向上游 `susuy0725/web-mai-chart-x` 提交 PR 的步驟，請參考 [docs/DEPLOY_AND_PR.md](./docs/DEPLOY_AND_PR.md)。
