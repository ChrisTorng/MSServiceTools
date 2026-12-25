# MSServiceTools

![Project preview](docs/project-preview.webp)

Actual CLI dry run with a fictional task; no Microsoft account or data is modified.

Local Microsoft To Do command-line tools using the Microsoft 365 MCP server (stdio) and Microsoft Graph.

## ToDo.exe

[Usage and examples](ToDo.md): create tasks, remember an account, select/create lists, parse dates from titles and import multiline clipboard text.

## MCP verification

Requires Node.js 22+ and a Microsoft account with `User.Read Tasks.ReadWrite` access. Device login uses Microsoft's official sign-in page.

```powershell
npm.cmd ci
Copy-Item config.example.json config.local.json
npm.cmd run doctor
npm.cmd run login
npm.cmd run lists
npm.cmd run preview
npm.cmd run create-test
npm.cmd run verify
```

Set your account, exact test list and org mode in `config.local.json`; keep existing configuration. `preview` is read-only; `create-test` writes once, then reads back the new task. The receipt and write lock prevent duplicate creation on retries. If a request outcome is unknown, inspect the target list and receipt before retrying. The verification does not prove reminder delivery.

Keep credentials, configuration and `.local/` private. Access is delegated to the specified Microsoft account; no public HTTP server is exposed.

## License

[MIT License](LICENSE).
