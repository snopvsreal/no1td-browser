// no1tdBrowser.exe: mở app bằng Python đi kèm (python\pythonw.exe -m n1b.cli …), không hiện cửa sổ đen.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("no1tdBrowser")]
[assembly: AssemblyProduct("no1tdBrowser")]

static class Launcher
{
    [STAThread]
    static int Main(string[] args)
    {
        string dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        string py = Path.Combine(dir, "python\\pythonw.exe");
        if (!File.Exists(py) || !Directory.Exists(Path.Combine(dir, "n1b")))
        {
            MessageBox.Show("Thiếu file của no1tdBrowser. Chạy lại bộ cài để sửa, dữ liệu của bạn không mất.", "no1tdBrowser", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
        string a = "-m n1b.cli";
        foreach (string x in args) a += " \"" + x.Replace("\"", "") + "\"";
        ProcessStartInfo i = new ProcessStartInfo(py, a);
        i.WorkingDirectory = dir;
        i.UseShellExecute = false;
        i.EnvironmentVariables.Remove("PYTHONHOME");
        i.EnvironmentVariables.Remove("PYTHONPATH");
        i.EnvironmentVariables["PYTHONNOUSERSITE"] = "1";
        i.EnvironmentVariables["PYTHONUTF8"] = "1";
        Process.Start(i);
        return 0;
    }
}
