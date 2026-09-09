using System;
using System.Diagnostics;
using System.IO;
using System.Text;

internal static class ToDo
{
    // Windows command-line quoting; preserve Unicode, quotes and trailing slashes.
    private static string Quote(string value)
    {
        StringBuilder result = new StringBuilder("\"");
        int slashes = 0;
        foreach (char c in value)
        {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') result.Append('\\', slashes * 2 + 1);
            else result.Append('\\', slashes);
            result.Append(c);
            slashes = 0;
        }
        result.Append('\\', slashes * 2);
        return result.Append('"').ToString();
    }

    public static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.InputEncoding = new UTF8Encoding(false);
        string directory = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(directory, "src", "todo.mjs");
        if (!File.Exists(script))
        {
            Console.Error.WriteLine("找不到 src/todo.mjs，請將 ToDo.exe 保留於完整專案目錄中。");
            return 1;
        }
        StringBuilder arguments = new StringBuilder(Quote(script));
        foreach (string arg in args) arguments.Append(' ').Append(Quote(arg));
        string bundledNode = Path.Combine(directory, "runtime", "node.exe");
        ProcessStartInfo info = new ProcessStartInfo(File.Exists(bundledNode) ? bundledNode : "node.exe", arguments.ToString());
        info.UseShellExecute = false;
        info.WorkingDirectory = directory;
        try
        {
            using (Process process = Process.Start(info))
            {
                Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e) { e.Cancel = true; };
                process.WaitForExit();
                return process.ExitCode;
            }
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("無法啟動 ToDo：" + error.Message + "。請確認已安裝 Node.js 22+，並執行 npm.cmd ci。");
            return 1;
        }
    }
}
