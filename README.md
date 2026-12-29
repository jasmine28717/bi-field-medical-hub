# FieldMed Hub — Field Medical Intelligence PWA (GitHub Pages + Google Sheets API)

與 **ShadowFlow** 相同的 **GitHub Pages 靜態 PWA** 手機 App 架構：iPhone / Android 打開網址並「加入主畫面」即可變成**全螢幕原生感 App**（無 Google Apps Script 上方橫幅、支援離線暫存、手機單手 15 秒語音速記＋拍 Slide 上傳 Drive）。

> **隱私安全設計**：本專案公開前端（`docs/`）**不含任何醫師名單、醫院資料、試算表 ID 或拜訪紀錄**。所有業務資料皆留在你的私人 Google Sheet 與 Google Drive，需在手機「⚙️ 設定」填入你的 Apps Script 網址與私人密碼（`ACCESS_PIN`）才會連線同步。

---

## 2 步驟啟用你的手機 App

### 步驟 1：設定 Google Apps Script 私人 API（1 分鐘）
1. 打開你的 Google Sheet（`BI Field Medical & Zongertinib Pre-Launch Hub`）→ 上方選單點 **擴充功能 → Apps Script**。
2. 將 `Code.gs` 全部替換成 `apps-script/Code.gs`，並把第一行的 `CHANGE_ME_TO_YOUR_PIN` 改成你自己記得的私人密碼（例如 `MyPin2026!`）。
3. 點右上角 **部署 → 新增部署作業 → 網頁應用程式**：
   - **執行身分**：`我`（Me）
   - **誰可以存取**：`所有人`（Anyone — 跨網域 PWA 連線必須選此項，但每次存取都會強制驗證你的 `ACCESS_PIN`）
4. 複製產生的 `https://script.google.com/macros/s/.../exec` 網址。

### 步驟 2：部署到 GitHub Pages（比照 ShadowFlow！）
1. 在 GitHub 建立新 Repo：`bi-field-medical-hub`（Public 即可免費使用 GitHub Pages，因不含任何私人資料）。
2. 推送本專案至 GitHub：
   ```bash
   cd /Users/jasmine/.gemini/antigravity/scratch/bi-field-medical-hub
   git remote add origin https://github.com/jasmine28717/bi-field-medical-hub.git
   git branch -M main
   git push -u origin main
   ```
3. 到 GitHub Repo 的 **Settings → Pages**：
   - **Source**：`Deploy from a branch`
   - **Branch**：`main`，資料夾選 **`/docs`** → 點 **Save**。
4. 約 1 分鐘後，用手機打開 `https://jasmine28717.github.io/bi-field-medical-hub/`：
   - 點右上角 **⚙️** 貼入你的 Apps Script 網址與 `ACCESS_PIN` → 按「測試並儲存連線」。
   - iPhone Safari 點底部 **分享 ⬆️ → 加入主畫面**，從此桌面一鍵全螢幕開啟！
