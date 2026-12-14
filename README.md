# Mainote → Web mai Chart X Preview（雙子專案）

本專案拆分為兩個獨立子專案，提供 **零擴充套件、零專案副作用、手機優先** 的 maimai 譜面快速預覽工作流：

```text
.
├── preview-api/                # 子專案 1：WMCX 無狀態 /preview/ 純看譜頁與 URL API
│   ├── package.json
│   ├── preview/                # 與 WMCX repo 100% 同結構（可直接複製進 WMCX Fork 發 PR）
│   │   ├── index.html          # 手機優先響應式看譜頁
│   │   ├── preview.css         # 桌面／平板／手機直屏與橫屏安全區適配
│   │   ├── preview.js          # 無狀態渲染與播放控制主程式
│   │   ├── api.js              # URL Hash / Query API 解析與編碼模組
│   │   ├── miniPreview.js      # 底部可拖動水平迷你預覽軌道（含縮放）
│   │   └── codeFollow.js       # 可選跟隨播放高亮 simai 代碼區（支援點擊跳轉）
│   ├── scripts/
│   │   ├── sync-wmcx-core.mjs  # Git sparse-checkout 只抓 ~4.2MB 最小渲染核心至 vendor/
│   │   ├── dev.mjs             # 本機預覽伺服器（將 /preview/ 與 vendor/ 合併掛載）
│   │   └── build-standalone.mjs# 打包 ~4.3MB 輕量獨立靜態站至 dist/
│   └── test/
│       └── preview-api.test.mjs# URL API 自動化測試
├── bookmarklet/                # 子專案 2：Mainote 1-Click 純書籤
│   ├── package.json
│   ├── src/bookmarklet.js      # 未壓縮 1-Click 書籤原始碼
│   ├── scripts/build.mjs       # 零依賴建置腳本（正式版／本地版＋自訂網址安裝頁）
│   ├── dist/                   # 產出 bookmarklet.txt / bookmarklet-local.txt / install.html
│   └── test/bookmarklet.test.mjs
├── docs/DEPLOY_AND_PR.md       # 輕量部署（Cloudflare / GitHub Pages）與發 PR 完整步驟
├── AGENTS.md                   # AI Agent 協作規範與專案紅線
└── .gitignore                  # 排除 vendor/ 與 dist/，保持 repo 極輕量
```

---

## 一、`preview-api/` 開發指令

```bash
# 1. 透過 Git sparse-checkout 只抓取 WMCX 最小渲染核心（約 4.2 MB，不整包 clone）
npm --prefix preview-api run sync

# 2. 執行 URL API 單元測試
npm --prefix preview-api test

# 3. 啟動本機開發伺服器 -> http://127.0.0.1:4173/preview/
npm --prefix preview-api run dev

# 4. 打包成超輕量獨立靜態網站 -> preview-api/dist/（約 4.3 MB）
npm --prefix preview-api run build
```

## 一之二、`bookmarklet/` 開發與安裝指令

```bash
# 建置 dist/bookmarklet.txt、dist/bookmarklet-local.txt 與 dist/install.html
npm --prefix bookmarklet run build

# 指定自訂部署網址建置正式書籤
PREVIEW_URL="https://<你的網域>/preview/" npm --prefix bookmarklet run build

# 執行跨子專案合約測試（驗證書籤輸出可直接被 preview-api 解析）
npm --prefix bookmarklet test
```
> 桌面瀏覽器可直接開啟 `bookmarklet/dist/install.html` 拖曳書籤至書籤列（亦支援在頁面即時填入自訂預覽網址）；iOS / iPadOS Safari 點「複製」貼入書籤網址欄即可。

---

## 二、`/preview/` URL API 規格

- **無狀態保證**：不讀寫 `IndexedDB`（`SimaiEditorDB`）、不寫入 `localStorage`、不觸發帳號／Google Drive／外掛／歡迎頁，關閉分頁即釋放。
- **壓縮格式（主力）**：
  `/preview/#import=<base64url(deflate-raw(JSON))>`（亦相容 `gzip` 與未壓縮 UTF-8 JSON）
- **純文字除錯格式**：
  `/preview/#simai=<urlencoded>&title=<曲名>&diff=<難度>&lv=<等級>`
- **Payload JSON（v1）**：
  ```json
  {
    "v": 1,
    "src": "mainote",
    "url": "https://mai-notes.com/player/<uuid>",
    "title": "曲名",
    "artist": "曲師",
    "diff": "Re:MASTER",
    "lv": "15",
    "bpm": "088",
    "des": "譜師",
    "simai": "(88.8)\n{128}..."
  }
  ```
- **可選控制參數**（放 Hash 或 Query 皆可）：
  - `speed`：播放倍速（`0.25` ~ `2.0`，預設 `1.0`）
  - `hs`：音符流速（`1.0` ~ `12.0`，預設 `6.5`）
  - `t`：起始時間秒數（預設 `0`）
  - `sfx`：`0` / `false` 關閉音效
  - `sensor`：`1` / `true` 顯示觸控感應區
  - `code`：`1` / `true` 預設展開跟隨高亮代碼區

---

## 三、如何自行部署輕量獨立版（~4.3 MB）

1. 執行：
   ```bash
   npm --prefix preview-api run sync
   npm --prefix preview-api run build
   ```
2. 產出的 `preview-api/dist/` 即為完整靜態網站（僅含 `preview/` + 最小 `Scripts/` + `Skin/Default` + `Skin/Shared` + `Sounds/*.ogg` + `LICENSE`，無主編輯器與多餘資源）。
3. 部署方式任選其一：
   - **Cloudflare Pages**：直接上傳 `preview-api/dist/`，或連接 Git repo 設定 Build command 為 `npm --prefix preview-api run sync && npm --prefix preview-api run build`、Output directory 為 `preview-api/dist`。
   - **GitHub Pages**：將 `preview-api/dist/` 內容透過 GitHub Actions (`actions/deploy-pages`) 部署即可；根路徑會自動保留 `#import=...` 導向 `./preview/`。

---

## 四、如何向上游 `susuy0725/web-mai-chart-x` 提出 PR

1. 在 GitHub 上對 `susuy0725/web-mai-chart-x` 按 **Fork**。
2. 在另一個獨立資料夾淺層 Clone 你的 Fork 並開分支：
   ```bash
   git clone --depth 1 https://github.com/<你的帳號>/web-mai-chart-x.git
   cd web-mai-chart-x
   git checkout -b feat/url-preview
   ```
3. 直接將本專案的 `preview-api/preview/` 整個資料夾複製為 `web-mai-chart-x/preview/`（**無需修改任何相對路徑**，也不需改動主編輯器既有檔案）。
4. （選配）若希望離線 PWA 也快取預覽頁，將 `./preview/index.html`、`./preview/preview.css`、`./preview/preview.js`、`./preview/api.js`、`./preview/miniPreview.js`、`./preview/codeFollow.js` 加入 `sw.js` 的 `ASSETS`。
5. 執行原專案內建檢查並快速抽測：
   ```bash
   node .github/scripts/check-repo.mjs
   ```
   - 啟動本機伺服器確認 `/`（主編輯器首頁載入無報錯）與 `/preview/#import=...`（預覽頁正常播放且 `SimaiEditorDB` 無新增資料）。
6. 推送分支至你的 Fork 後，於 GitHub 建立 Pull Request 合併回 `susuy0725/web-mai-chart-x`。
