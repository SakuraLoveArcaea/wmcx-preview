# 輕量部署與發 PR 完整指南

## 一、自行輕量部署（約 4.3 MB，不含主編輯器）

### 本機打包測試
```bash
npm --prefix preview-api run sync
npm --prefix preview-api run build
```
產出位於 `preview-api/dist/`，內含：
- `index.html`（自動保留 `#import=...` 導向 `./preview/`）
- `preview/`（純看譜頁面）
- 最小必要 `Scripts/`、`Skin/Default`、`Skin/Shared`、`Sounds/*.ogg`、`LICENSE`

### Cloudflare Pages 部署
1. 連結你的 GitHub Repository。
2. Build command：`npm --prefix preview-api run sync && npm --prefix preview-api run build`
3. Build output directory：`preview-api/dist`

### GitHub Pages 自動部署（Workflow 範本）
在 repo 建立 `.github/workflows/deploy-preview.yml`：
```yaml
name: Deploy Lightweight Preview

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

jobs:
  build-and-deploy:
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm --prefix preview-api run sync
      - run: npm --prefix preview-api run build
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: preview-api/dist
      - id: deployment
        uses: actions/deploy-pages@v4
```

---

## 二、向上游 `susuy0725/web-mai-chart-x` 提出 PR

### 1. 準備 Fork 分支
```bash
# 在 GitHub 上對 susuy0725/web-mai-chart-x 按 Fork 後，於另一個獨立資料夾執行：
git clone --depth 1 https://github.com/<你的帳號>/web-mai-chart-x.git
cd web-mai-chart-x
git checkout -b feat/url-preview
```

### 2. 複製檔案（零修改）
將本專案的 `preview-api/preview/` 整個資料夾複製為 `web-mai-chart-x/preview/`。
- 所有相對路徑（`../Scripts/`、`../Skin/`、`../Sounds/`）已與上游 100% 對齊。
- **不需修改任何 WMCX 主編輯器既有檔案**（零回歸風險）。
- （選配）若要讓離線 PWA 快取預覽頁，將 `preview/` 內 6 個檔案加入 `sw.js` 的 `ASSETS`。

### 3. PR 提交前最小檢查清單
- [ ] 執行上游檢查腳本通過：`node .github/scripts/check-repo.mjs`
- [ ] 本機開一次 `/` 確認原主編輯器首頁載入正常、無 Console 錯誤
- [ ] 本機開一次 `/preview/#import=...` 確認預覽正常播放且 `SimaiEditorDB` / `localStorage` 零寫入
- [ ] 推送分支 `git push -u origin feat/url-preview` 並於 GitHub 開啟 Pull Request
