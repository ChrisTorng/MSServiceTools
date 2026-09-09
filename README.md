# MSServiceTools — Microsoft To Do 初始驗證

**新增 Console：** 使用專案目錄中的 `ToDo.exe`，支援命令列新增、帳號記憶、清單選擇／建立、標題日期解析及剪貼簿多行匯入。見 [ToDo.exe 使用說明](ToDo.md)。

本階段透過 **Softeria ms-365-mcp-server 0.151.0** 建立及讀回一個測試待辦事項。尚未建置排程、對外服務或完整自動化。使用 Node.js 22 以上版本；可在 Windows / Node.js 24 執行。

## 驗證方式

使用自己的帳號與測試清單執行下列步驟，確認 MCP 握手、登入、寫入及讀回結果。驗證紀錄僅保存在本機，不應作為範例資料提交。

## 連線與身分驗證分成兩段

```text
你 → 本機 MSServiceTools 指令 → MCP client（官方 SDK）
                                ↓ stdio：啟動子程序及 MCP 握手
                          Softeria MCP server
                                ↓ Microsoft 登入 / Graph 授權
                          你的 Microsoft To Do
```

1. **你／工具連 MCP**：目前使用 stdio。本機工具直接啟動 MCP 子程序，以作業系統的執行權限控制存取，沒有開放 HTTP 網址，也沒有另一組 MCP 密碼。`doctor` 成功代表協定握手和必要工具可用，**不代表 Microsoft 授權已成功**。
2. **MCP 連 M365**：由你在 Microsoft 官方裝置登入頁完成登入與同意授權。Softeria 取得委派授權並處理快取與更新。`lists` 必須真正從 Graph 讀回清單；`create-test` 必須寫入並以另一個 MCP 呼叫讀回，欄位全數符合才算通過。

Softeria 的 Work mode 是 `--org-mode`。本專案設定 `orgMode: true`，同時只啟用 To Do 及基本身分工具，Graph 權限限定 `User.Read Tasks.ReadWrite`。Microsoft 個人帳號可驗證 To Do；這不會賦予 Teams / SharePoint 的企業功能，也不能證明企業租戶可用。OAuth 流程本身也可能要求基本登入及離線存取範圍。

## 開始操作（PowerShell）

在專案目錄執行：

```powershell
npm.cmd ci
Copy-Item config.example.json config.local.json
```

首次建立設定即可；若已有 `config.local.json`，請保留它。在該檔填入登入帳號、既有清單的完整名稱，以及 `orgMode`。設定檔已排除於 Git。

```powershell
npm.cmd run doctor
npm.cmd run login
npm.cmd run lists
npm.cmd run preview
npm.cmd run create-test
npm.cmd run verify
```

| 步驟 | 通過條件 | 寫入 To Do |
| --- | --- | --- |
| doctor | `mcpHandshake: true`、`missing: []` | 否 |
| login | 在 Microsoft 頁面完成指定帳號登入 | 否 |
| lists | `microsoft365Read: true`、找到唯一且名稱完全相符的清單 | 否 |
| preview | 顯示預計寫入的繁體中文內容、日期、時間 | 否 |
| create-test | 建立一項後讀回，`passed: true` | 是，首次一項 |
| verify | 以保存的 ID 再讀回，`passed: true` | 否 |

Microsoft 裝置登入需要保持 login 指令執行；驗證碼過期時重跑 login。若在 Codex 中執行，網路或系統憑證儲存區可能需要執行環境授權；一般 PowerShell 不受 Codex 的沙箱限制。

## 項目內容與人工確認

預設標題為「範例待辦事項」，到期日是產生預覽當下的台北次日，提醒是該日台北時間 09:00，重要性為 `high`。備註含繁體中文及唯一識別碼。

預览儲存在 `.local/plan.json`，重跑保留相同內容。寫入前可編輯該檔。若尚未寫入但預覽已過期，可移除 plan.json 後重新 preview；不要移除 receipt.json 來重試未知結果的寫入。

請在 [Microsoft To Do](https://to-do.office.com/tasks/) 登入相同帳號，開啟指定清單，確認標題／備註的繁體中文、到期日、提醒時間、重要星號。`dueDateTime`、`reminderDateTime` 使用 `Taipei Standard Time`；讀回時也接受 Graph 轉為相同時刻的 UTC。API 核對成功只證明提醒設定已保存；要驗證實際通知，仍需在提醒時間檢查已開啟通知的 To Do 用戶端。

## 防止重複寫入與紀錄

- `.local/receipt.json` 在送出寫入前保存 `pending` 意圖，收到 ID 後保存該 ID；成功後重跑 create-test 只讀回既有項目。
- 若 POST 逾時或程序中斷且沒有 ID，停止重送；先在指定清單用備註的 `MSServiceTools:` 識別碼核對，再由後續處理恢復紀錄。
- 同時執行 create-test 會由 `.local/write.lock` 阻擋。異常中斷留下鎖時，確認原程序已結束並核對 receipt.json 狀態後，才可移除 write.lock；pending 仍不允許重送。
- 同名清單不會任選一個；清單分頁不完整也不會寫入。
- `.local/doctor.json`、`lists.json`、`verification.json` 分別保存握手、讀取及欄位核對結果。這些是本機私人紀錄，不提交 Git。
- 帳號使用 Softeria `--expected-username` 鎖定。首次登入前釘選帳號不存在，因此 doctor 僅做無登入的功能探索；實際資料呼叫均使用鎖定帳號。
- Softeria 優先使用作業系統憑證儲存區；檔案 fallback 位於 `.local/`。加密金鑰也可能存在同一目錄，不能視為能防止本機其他使用者讀取的獨立保護。不要分享或提交 `.local/`，也不要貼出權杖。

## 常見問題

| 現象 | 處理 |
| --- | --- |
| MCP 啟動立即關閉 | 先 login；查閱 `.local/logs/error.log`，可能是指定帳號尚未登入 |
| 登入其他帳號 | 使用設定中的帳號重新 login；釘選檢查會拒絕其他帳號 |
| Microsoft 要求管理員同意／禁止 device code | 由租戶管理員確認政策；可之後改用自己的 Entra app 或瀏覽器授權流程 |
| 403 / insufficient privileges | 重新授權並確認 `Tasks.ReadWrite`，以及帳號是否能使用 To Do |
| 找不到指定清單 | 確認帳號及完整清單名稱（大小寫與空格必須相符） |
| `passed: false` | 比對 verification.json 的 expected、actual 與 checks；不會自動再新增 |

## 之後的部署選擇

| 形式 | 你連 MCP | MCP 連 Microsoft |
| --- | --- | --- |
| 現在：本機 | stdio / 本機程序權限 | 委派登入及本機快取 |
| 自用 Tailscale 服務 | 私有網路 + Streamable HTTP / OAuth | Microsoft 委派授權 |
| 公開服務 | HTTPS + MCP OAuth、服務的使用者授權與隔離 | 每位使用者自己的 Microsoft 授權 |

Tailscale 的可達性和 ACL 不會取代 Microsoft 授權。Softeria HTTP 模式預設要求 Bearer token / OAuth；之後若試 HTTP，應明確綁定 `127.0.0.1` 或指定私有介面，先驗證未登入被拒絕，再驗證 OAuth 用戶端可讀寫。本階段尚未測試 HTTP、Tailscale 或公開服務，因此不會宣稱它們已可用。部署方式可依使用需求另行規劃。

## 開發驗證與來源

`npm.cmd test` 測試時間轉換、欄位遺失、MCP 錯誤、清單唯一性／分頁及寫入結果不確定時避免重複新增。這些測試不連 Microsoft，不能取代上述實際驗證。

- [Softeria 原始碼及認證說明](https://github.com/Softeria/ms-365-mcp-server)
- [Microsoft Graph todoTask 欄位](https://learn.microsoft.com/en-us/graph/api/resources/todotask?view=graph-rest-1.0)
- [Microsoft Graph 建立待辦及授權](https://learn.microsoft.com/en-us/graph/api/todotasklist-post-tasks?view=graph-rest-1.0)
