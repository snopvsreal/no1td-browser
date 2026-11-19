// M2 B3b — MÃ THỬ NGHIỆM (spike/, không vào sản phẩm): tiến trình trợ giúp tạo Chromium NẰM TRONG một Windows Job Object
// NGAY LÚC TẠO (PROC_THREAD_ATTRIBUTE_JOB_LIST — không có khoảng hở giữa tạo và gán), Job có KILL_ON_JOB_CLOSE.
//
// Cách dùng (do app gọi, không chạy tay):
//   no1td-job.exe <PID app> <taoUs app> <tên Job> <tệp khóa> -- <chrome.exe> <đối số...>
//   - Danh tính app (PID + thời điểm tạo, micro giây) được kiểm TRÊN handle trợ giúp giữ: PID bị dùng lại => từ chối.
//   - Báo "bat-dau" (danh tính của chính trợ giúp) rồi CHỜ tới khi tệp khóa chứa "choPhep":"<pid>-<taoUs>" của chính nó mới tạo
//     Chromium. Bất biến: khóa CHƯA có danh tính trợ giúp => CHẮC CHẮN chưa có Chromium nào được tạo cho phiên đó.
//     App chết trong lúc chờ => thoát, không tạo gì.
//   - Nhận các fd 0..4 từ app theo cơ chế CRT (STARTUPINFO.lpReserved2, cách Node/libuv truyền stdio) và CHUYỂN NGUYÊN cho
//     Chromium: fd 3/4 là pipe CDP (--remote-debugging-pipe) => app nói chuyện thẳng với Chromium, trợ giúp không đọc gì.
//   - fd 5 là kênh báo cáo của trợ giúp cho app (một dòng JSON mỗi sự kiện); KHÔNG chuyển cho Chromium.
//   - fd 6 (tùy chọn, B4b) là kênh LỆNH từ app; KHÔNG chuyển cho Chromium. App ghi "don" ⇒ trợ giúp kết thúc cả Job NGAY và
//     xác nhận Job rỗng (dùng khi mất CDP — NT6). Kênh lệnh đóng/lỗi (app chết, app bỏ kênh) ⇒ cũng dọn (hướng an toàn).
//   - Chờ đồng thời: app (PID cha) chết  -> thoát => handle Job cuối cùng đóng => Windows giết cả cây Chromium.
//                    Chromium chính thoát -> TerminateJobObject (dọn tiến trình con còn sót) rồi thoát cùng mã.
//   - Trợ giúp bị giết bất kỳ lúc nào -> handle Job đóng theo => cây bị giết (hướng an toàn).
// Job có tên (Local\<tên Job>) để công cụ kiểm thử mở ra liệt kê PID trong Job; kiểm thử chỉ mở đọc rồi đóng ngay.

using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

static class No1tdJob
{
    const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
    const uint CREATE_UNICODE_ENVIRONMENT = 0x00000400;
    const int STARTF_USESTDHANDLES = 0x00000100;
    const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;
    const int JobObjectExtendedLimitInformation = 9;
    static readonly IntPtr PROC_THREAD_ATTRIBUTE_JOB_LIST = (IntPtr)0x0002000D;
    static readonly IntPtr PROC_THREAD_ATTRIBUTE_HANDLE_LIST = (IntPtr)0x00020002;
    const uint HANDLE_FLAG_INHERIT = 0x00000001;
    const uint PROCESS_TERMINATE = 0x0001;
    const uint STILL_ACTIVE = 259;
    const uint SYNCHRONIZE = 0x00100000;
    const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    const uint WAIT_OBJECT_0 = 0;
    const uint INFINITE = 0xFFFFFFFF;

    // Trường chuỗi khai báo IntPtr (không phải string): GetStartupInfoW trả con trỏ của hệ thống; nếu là string, .NET sẽ cố
    // giải phóng vùng nhớ không phải của nó => hỏng heap (0xC0000374, đã gặp 19/11/2026).
    [StructLayout(LayoutKind.Sequential)]
    struct STARTUPINFO
    {
        public int cb; public IntPtr lpReserved; public IntPtr lpDesktop; public IntPtr lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow; public short cbReserved2; public IntPtr lpReserved2;
        public IntPtr hStdInput, hStdOutput, hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct STARTUPINFOEX { public STARTUPINFO StartupInfo; public IntPtr lpAttributeList; }
    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit;
        public UIntPtr Affinity; public uint PriorityClass, SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct IO_COUNTERS { public ulong a, b, c, d, e, f; }
    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation; public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern void GetStartupInfoW(out STARTUPINFO si);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateJobObjectW(IntPtr a, string name);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int cls, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info, int len);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attr, IntPtr value, IntPtr size, IntPtr prev, IntPtr retSize);
    [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string dir, ref STARTUPINFOEX si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint WaitForMultipleObjects(int n, IntPtr[] h, bool all, uint ms);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessTimes(IntPtr h, out long create, out long exit, out long kernel, out long user);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetHandleInformation(IntPtr h, uint mask, uint flags);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateProcess(IntPtr h, uint code);
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint WaitForSingleObject(IntPtr h, uint ms);

    // Chế độ kiểm/dừng MỘT tiến trình theo danh tính (PID + thời điểm tạo ms), trên CÙNG MỘT handle:
    //   no1td-job.exe --kiem <pid> <taoUs>  -> in: song | chet | khac | khong-biet   (taoUs: micro giây từ 1601)
    //   no1td-job.exe --giet <pid> <taoUs>  -> in: da-giet | chet | khac | khong-chet | khong-biet
    //   no1td-job.exe --dong <pid> <taoUs>  -> in: da-gui-dong | khong-co-cua-so | chet | khac | khong-biet (WM_CLOSE tới cửa sổ của nó)
    // Mở handle TRƯỚC, đọc thời điểm tạo TỪ handle đó, rồi (nếu đúng) TerminateProcess trên handle đó => PID không thể bị
    // dùng lại giữa lúc kiểm và lúc dừng (handle giữ tiến trình cũ, kể cả khi nó đã thoát).
    static int KiemGiet(string cheDo, int pid, long taoUs)
    {
        IntPtr h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE | (cheDo == "--giet" ? PROCESS_TERMINATE : 0), false, pid);
        if (h == IntPtr.Zero)
        {
            int loi = Marshal.GetLastWin32Error();
            Console.WriteLine(loi == 87 ? "chet" : "khong-biet"); // 87: không có tiến trình PID này; 5: thiếu quyền
            return 0;
        }
        try
        {
            long tao, x, y, z;
            if (!GetProcessTimes(h, out tao, out x, out y, out z)) { Console.WriteLine("khong-biet"); return 0; }
            long taoNayUs = tao / 10; // micro giây từ 1601 (FILETIME / 10) — so chính xác tới micro giây
            if (taoNayUs != taoUs) { Console.WriteLine("khac"); return 0; }
            uint ma;
            if (!GetExitCodeProcess(h, out ma)) { Console.WriteLine("khong-biet"); return 0; }
            if (ma != STILL_ACTIVE && WaitForSingleObject(h, 0) == WAIT_OBJECT_0) { Console.WriteLine("chet"); return 0; }
            if (cheDo == "--kiem") { Console.WriteLine("song"); return 0; }
            if (cheDo == "--dong")
            {
                // Đóng LỊCH SỰ: gửi WM_CLOSE tới mọi cửa sổ cấp cao của ĐÚNG tiến trình này. Handle đang giữ => PID không thể bị dùng
                // lại trong lúc này (không có khoảng hở giữa kiểm danh tính và gửi lệnh).
                int soCuaSo = 0;
                EnumWindows((hwnd, l) =>
                {
                    uint p; GetWindowThreadProcessId(hwnd, out p);
                    if (p == (uint)pid) { PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero); soCuaSo++; }
                    return true;
                }, IntPtr.Zero);
                Console.WriteLine(soCuaSo > 0 ? "da-gui-dong" : "khong-co-cua-so");
                return 0;
            }
            if (!TerminateProcess(h, 1)) { Console.WriteLine("khong-chet"); return 0; }
            Console.WriteLine(WaitForSingleObject(h, 5000) == WAIT_OBJECT_0 ? "da-giet" : "khong-chet");
            return 0;
        }
        finally { CloseHandle(h); }
    }
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool WriteFile(IntPtr h, byte[] buf, int n, out int written, IntPtr ov);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool ReadFile(IntPtr h, byte[] buf, int n, out int read, IntPtr ov);
    delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    const uint WM_CLOSE = 0x0010;

    // Kênh lệnh (fd 6): luồng riêng đọc; nhận "don" hoặc kênh đóng/lỗi => bật lenhDon. lyDoDon ghi lý do để báo cáo.
    static readonly System.Threading.ManualResetEvent lenhDon = new System.Threading.ManualResetEvent(false);
    static volatile string lyDoDon = null;
    static void NgheLenh(IntPtr kenh)
    {
        var t = new System.Threading.Thread(() =>
        {
            var buf = new byte[64];
            var da = new StringBuilder();
            for (;;)
            {
                int n;
                if (!ReadFile(kenh, buf, buf.Length, out n, IntPtr.Zero) || n == 0) { lyDoDon = "kenh-lenh-dong"; lenhDon.Set(); return; }
                da.Append(Encoding.ASCII.GetString(buf, 0, n));
                if (da.ToString().Contains("don")) { lyDoDon = "lenh-don"; lenhDon.Set(); return; }
                if (da.Length > 1024) da.Clear();
            }
        });
        t.IsBackground = true;
        t.Start();
    }

    static IntPtr kenhBaoCao = IntPtr.Zero;

    static void BaoCao(string json)
    {
        if (kenhBaoCao == IntPtr.Zero) return;
        byte[] b = Encoding.UTF8.GetBytes(json + "\n");
        int w; WriteFile(kenhBaoCao, b, b.Length, out w, IntPtr.Zero);
    }

    static string ChuoiJson(string s) { return "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\""; }

    // Dựng dòng lệnh theo quy tắc trích dẫn của CommandLineToArgvW.
    static string TrichDan(string a)
    {
        if (a.Length > 0 && a.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return a;
        var sb = new StringBuilder("\"");
        int gach = 0;
        foreach (char c in a)
        {
            if (c == '\\') { gach++; continue; }
            if (c == '"') { sb.Append('\\', gach * 2 + 1); sb.Append('"'); gach = 0; continue; }
            sb.Append('\\', gach); gach = 0; sb.Append(c);
        }
        sb.Append('\\', gach * 2); sb.Append('"');
        return sb.ToString();
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenJobObjectW(uint access, bool inherit, string name);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int cls, IntPtr info, int len, out int retLen);
    const uint JOB_OBJECT_QUERY = 0x0004;
    const int JobObjectBasicProcessIdList = 3;
    const int JobObjectBasicAccountingInformation = 1;

    // Chế độ kiểm thử, chỉ đọc: no1td-job.exe --liet-ke <tên Job>  -> in các PID đang trong Job, mỗi dòng một PID.
    // Mã thoát: 0 đọc được; 4 Job không tồn tại; khác: lỗi (KHÔNG được hiểu là Job rỗng).
    static int LietKe(string tenJob)
    {
        IntPtr job = OpenJobObjectW(JOB_OBJECT_QUERY, false, "Local\\" + tenJob);
        if (job == IntPtr.Zero)
        {
            int loi = Marshal.GetLastWin32Error();
            Console.Error.WriteLine("không mở được Job " + tenJob + " (" + loi + ")");
            return loi == 2 ? 4 : 2; // 4: Job không tồn tại (ERROR_FILE_NOT_FOUND); 2: lỗi khác (thiếu quyền...)
        }
        try
        {
            int toiDa = 4096;
            int kich = 8 + toiDa * IntPtr.Size;
            IntPtr buf = Marshal.AllocHGlobal(kich);
            int ra;
            if (!QueryInformationJobObject(job, JobObjectBasicProcessIdList, buf, kich, out ra)) { Console.Error.WriteLine("QueryInformationJobObject lỗi " + Marshal.GetLastWin32Error()); return 3; }
            int so = Marshal.ReadInt32(buf, 4); // NumberOfProcessIdsInList
            for (int i = 0; i < so; i++) Console.WriteLine(Marshal.ReadIntPtr(buf, 8 + i * IntPtr.Size).ToInt64());
            Marshal.FreeHGlobal(buf);
            return 0;
        }
        finally { CloseHandle(job); }
    }

    static int Main(string[] args)
    {
        if (args.Length == 2 && args[0] == "--liet-ke") return LietKe(args[1]);
        if (args.Length == 3 && (args[0] == "--kiem" || args[0] == "--giet" || args[0] == "--dong"))
        {
            int pidK; long usK;
            if (!int.TryParse(args[1], out pidK) || pidK <= 0 || !long.TryParse(args[2], out usK) || usK <= 0) { Console.Out.Write("khong-biet"); return 2; }
            return KiemGiet(args[0], pidK, usK);
        }
        try { return Chay(args); }
        catch (Exception e)
        {
            if (!daTaoChromium) GhiXacNhan(); // lỗi TRƯỚC khi tạo Chromium => không có gì trong Job
            BaoCao("{\"loi\":" + ChuoiJson(e.Message) + "}");
            return 70;
        }
    }

    static int Chay(string[] args)
    {
        int ngan = Array.IndexOf(args, "--");
        if (args.Length < 6 || ngan != 4) throw new ArgumentException("cách dùng: no1td-job.exe <PID app> <taoUs app> <tên Job> <tệp khóa> -- <exe> <đối số...>");
        int pidCha; long taoUsCha;
        if (!int.TryParse(args[0], out pidCha) || pidCha <= 0 || !long.TryParse(args[1], out taoUsCha) || taoUsCha <= 0) throw new ArgumentException("danh tính app không hợp lệ");
        string tenJob = args[2];
        string tepKhoa = args[3];
        tepXacNhan = tepKhoa + ".job-rong";
        const int dauExe = 5;

        // 1. Đọc khối fd CRT mà app (Node/libuv) truyền: int số fd; byte cờ[số]; HANDLE handle[số].
        STARTUPINFO siCuaToi; GetStartupInfoW(out siCuaToi);
        if (siCuaToi.cbReserved2 < 4 || siCuaToi.lpReserved2 == IntPtr.Zero) throw new InvalidOperationException("không nhận được fd từ app");
        int soFd = Marshal.ReadInt32(siCuaToi.lpReserved2);
        if (soFd < 6) throw new InvalidOperationException("cần ít nhất 6 fd (0-4 cho Chromium, 5 kênh báo cáo), nhận " + soFd);
        if (siCuaToi.cbReserved2 < 4 + soFd * (1 + IntPtr.Size)) throw new InvalidOperationException("khối fd nhận được ngắn hơn số fd khai báo");
        var co = new byte[soFd];
        var handle = new IntPtr[soFd];
        for (int i = 0; i < soFd; i++) co[i] = Marshal.ReadByte(siCuaToi.lpReserved2, 4 + i);
        for (int i = 0; i < soFd; i++) handle[i] = Marshal.ReadIntPtr(siCuaToi.lpReserved2, 4 + soFd + i * IntPtr.Size);
        kenhBaoCao = handle[5];
        if (soFd >= 7 && handle[6] != IntPtr.Zero && handle[6] != (IntPtr)(-1))
        {
            // Kênh lệnh: không bao giờ cho Chromium kế thừa.
            if (!SetHandleInformation(handle[6], HANDLE_FLAG_INHERIT, 0)) throw new Win32Exception(Marshal.GetLastWin32Error(), "SetHandleInformation(fd 6)");
            NgheLenh(handle[6]);
        }

        // 2. Mở app (PID cha) để chờ nó chết, và KIỂM DANH TÍNH trên chính handle đó (PID có thể đã bị dùng lại nếu app chết
        //    trước khi trợ giúp kịp mở). Không mở được / sai danh tính / đã thoát => không tạo Chromium.
        IntPtr hCha = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, false, pidCha);
        if (hCha == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "không mở được tiến trình app " + pidCha);
        long taoCha, a0, b0, c0;
        if (!GetProcessTimes(hCha, out taoCha, out a0, out b0, out c0)) throw new Win32Exception(Marshal.GetLastWin32Error(), "GetProcessTimes(app)");
        if (taoCha / 10 != taoUsCha) throw new InvalidOperationException("PID " + pidCha + " không còn là app đã gọi (thời điểm tạo khác)");
        if (WaitForSingleObject(hCha, 0) == WAIT_OBJECT_0) throw new InvalidOperationException("app đã thoát");

        // 2b. Báo danh tính của chính trợ giúp, rồi chờ app ghi nó vào tệp khóa (cho phép tạo Chromium).
        long taoToi0, a1, b1, c1;
        GetProcessTimes(GetCurrentProcess(), out taoToi0, out a1, out b1, out c1);
        int pidToi = System.Diagnostics.Process.GetCurrentProcess().Id;
        danhTinhToi = pidToi + "-" + (taoToi0 / 10);
        BaoCao("{\"suKien\":\"bat-dau\",\"pidTroGiup\":" + pidToi + ",\"taoUsTroGiup\":\"" + (taoToi0 / 10) + "\"}");
        string dauHieu = "\"choPhep\":\"" + pidToi + "-" + (taoToi0 / 10) + "\"";
        bool duocPhep = false;
        for (int i = 0; i < 1500 && !duocPhep; i++) // tối đa ~30 giây
        {
            if (WaitForSingleObject(hCha, 20) == WAIT_OBJECT_0) { GhiXacNhan(); BaoCao("{\"suKien\":\"app-chet\",\"truocKhiTao\":true}"); return 3; }
            if (lenhDon.WaitOne(0)) { GhiXacNhan(); BaoCao("{\"suKien\":\"don-truoc-khi-tao\",\"lyDo\":" + ChuoiJson(lyDoDon) + "}"); return 4; }
            try
            {
                using (var fs = new FileStream(tepKhoa, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var r = new StreamReader(fs, Encoding.UTF8))
                    duocPhep = r.ReadToEnd().Contains(dauHieu);
            }
            catch (IOException) { /* đang được thay (ghi tạm + đổi tên) — đọc lại */ }
            catch (UnauthorizedAccessException) { }
        }
        if (!duocPhep) throw new InvalidOperationException("không nhận được cho phép tạo Chromium trong tệp khóa");

        // 3. Job KILL_ON_JOB_CLOSE. Mặc định KHÔNG tên ("-"): không tiến trình nào khác mở được để giữ handle (nếu giữ được, Job
        //    không đóng khi trợ giúp bị giết) hay gán tiến trình lạ. Có tên CHỈ ở chế độ kiểm thử (để liệt kê PID trong Job).
        //    Không bật BREAKAWAY_OK => tiến trình trong Job không tự tách ra được.
        IntPtr job = CreateJobObjectW(IntPtr.Zero, tenJob == "-" ? null : "Local\\" + tenJob);
        if (job == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateJobObject");
        if (tenJob != "-" && Marshal.GetLastWin32Error() == 183) throw new InvalidOperationException("Job tên này đã tồn tại: " + tenJob);
        var gioiHan = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        gioiHan.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, ref gioiHan, Marshal.SizeOf(gioiHan)))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "SetInformationJobObject");

        // 4. Khối fd cho Chromium: CHỈ fd 0..4 (không đưa kênh báo cáo fd 5 cho Chromium).
        const int soFdCon = 5;
        IntPtr khoiFd = Marshal.AllocHGlobal(4 + soFdCon + soFdCon * IntPtr.Size);
        Marshal.WriteInt32(khoiFd, soFdCon);
        for (int i = 0; i < soFdCon; i++) Marshal.WriteByte(khoiFd, 4 + i, co[i]);
        for (int i = 0; i < soFdCon; i++) Marshal.WriteIntPtr(khoiFd, 4 + soFdCon + i * IntPtr.Size, handle[i]);

        // Kênh báo cáo (fd 5) KHÔNG được kế thừa sang Chromium: tắt cờ kế thừa, VÀ giới hạn kế thừa đúng danh sách handle fd 0..4.
        if (!SetHandleInformation(handle[5], HANDLE_FLAG_INHERIT, 0)) throw new Win32Exception(Marshal.GetLastWin32Error(), "SetHandleInformation(fd 5)");
        var dsHandle = new List<IntPtr>();
        for (int i = 0; i < soFdCon; i++) if (handle[i] != IntPtr.Zero && handle[i] != (IntPtr)(-1) && !dsHandle.Contains(handle[i])) dsHandle.Add(handle[i]);

        // 5. Danh sách thuộc tính: JOB_LIST = [job] => tiến trình được tạo ĐÃ nằm trong Job; HANDLE_LIST = chỉ fd 0..4.
        IntPtr kichThuoc = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref kichThuoc);
        IntPtr dsThuocTinh = Marshal.AllocHGlobal(kichThuoc);
        if (!InitializeProcThreadAttributeList(dsThuocTinh, 2, 0, ref kichThuoc)) throw new Win32Exception(Marshal.GetLastWin32Error(), "InitializeProcThreadAttributeList");
        IntPtr oJob = Marshal.AllocHGlobal(IntPtr.Size);
        Marshal.WriteIntPtr(oJob, job);
        if (!UpdateProcThreadAttribute(dsThuocTinh, 0, PROC_THREAD_ATTRIBUTE_JOB_LIST, oJob, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "UpdateProcThreadAttribute(JOB_LIST)");
        IntPtr oHandle = Marshal.AllocHGlobal(IntPtr.Size * dsHandle.Count);
        for (int i = 0; i < dsHandle.Count; i++) Marshal.WriteIntPtr(oHandle, i * IntPtr.Size, dsHandle[i]);
        if (!UpdateProcThreadAttribute(dsThuocTinh, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, oHandle, (IntPtr)(IntPtr.Size * dsHandle.Count), IntPtr.Zero, IntPtr.Zero))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "UpdateProcThreadAttribute(HANDLE_LIST)");

        var si = new STARTUPINFOEX();
        si.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
        si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        si.StartupInfo.hStdInput = handle[0]; si.StartupInfo.hStdOutput = handle[1]; si.StartupInfo.hStdError = handle[2];
        si.StartupInfo.cbReserved2 = (short)(4 + soFdCon + soFdCon * IntPtr.Size);
        si.StartupInfo.lpReserved2 = khoiFd;
        si.lpAttributeList = dsThuocTinh;

        // Lệnh "don" đến trong lúc chuẩn bị (sau vòng chờ cho phép) => không tạo Chromium.
        if (lenhDon.WaitOne(0)) { GhiXacNhan(); BaoCao("{\"suKien\":\"don-truoc-khi-tao\",\"lyDo\":" + ChuoiJson(lyDoDon) + "}"); return 4; }
        var dongLenh = new StringBuilder();
        for (int i = dauExe; i < args.Length; i++) { if (i > dauExe) dongLenh.Append(' '); dongLenh.Append(TrichDan(args[i])); }
        PROCESS_INFORMATION pi;
        if (!CreateProcessW(args[dauExe], dongLenh, IntPtr.Zero, IntPtr.Zero, true, EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT, IntPtr.Zero, null, ref si, out pi))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateProcess");
        daTaoChromium = true;
        DeleteProcThreadAttributeList(dsThuocTinh);
        CloseHandle(pi.hThread);

        long taoLuc, a, b, c, taoLucToi;
        GetProcessTimes(pi.hProcess, out taoLuc, out a, out b, out c);
        GetProcessTimes(GetCurrentProcess(), out taoLucToi, out a, out b, out c);
        // FILETIME (100ns từ 1601) -> ms Unix
        long taoLucMs = (taoLuc - 116444736000000000L) / 10000;
        long taoLucToiMs = (taoLucToi - 116444736000000000L) / 10000;
        BaoCao("{\"suKien\":\"da-tao\",\"pid\":" + pi.dwProcessId + ",\"taoLuc\":" + taoLucMs + ",\"taoLucTroGiup\":" + taoLucToiMs
            + ",\"taoUs\":\"" + (taoLuc / 10) + "\",\"taoUsTroGiup\":\"" + (taoLucToi / 10) + "\""
            + ",\"job\":" + ChuoiJson(tenJob) + ",\"cachGan\":\"job-list\"}");

        // 6. Chờ: app chết -> thoát (Job đóng, cây bị giết); Chromium chính thoát -> dọn phần còn lại của Job rồi thoát.
        //    Lệnh "don" (hoặc kênh lệnh đóng) -> dọn cả Job ngay, xác nhận rỗng, thoát.
        IntPtr hLenh = lenhDon.SafeWaitHandle.DangerousGetHandle();
        uint kq = WaitForMultipleObjects(3, new[] { hCha, pi.hProcess, hLenh }, false, INFINITE);
        if (kq == WAIT_OBJECT_0)
        {
            BaoCao("{\"suKien\":\"app-chet\"}");
            DonJob(job, 1);
            return 3;
        }
        if (kq == WAIT_OBJECT_0 + 2)
        {
            BaoCao("{\"suKien\":\"lenh-don\",\"lyDo\":" + ChuoiJson(lyDoDon) + "}");
            return DonJob(job, 2) ? 0 : 75;
        }
        uint maThoat; GetExitCodeProcess(pi.hProcess, out maThoat);
        BaoCao("{\"suKien\":\"chromium-thoat\",\"ma\":" + maThoat + "}");
        // Chỉ thoát với mã 0 (và báo "job-rong") khi ĐÃ XÁC NHẬN Job không còn tiến trình nào. Không xác nhận được => mã 75:
        // app không được gỡ khóa.
        return DonJob(job, 0) ? (int)maThoat : 75;
    }

    static bool daTaoChromium = false;
    static string tepXacNhan = null;   // <tệp khóa>.job-rong
    // Ghi tệp xác nhận "không còn tiến trình nào của trợ giúp này" (chỉ gọi khi Job đã rỗng hoặc CHƯA tạo Chromium).
    static void GhiXacNhan()
    {
        if (tepXacNhan == null || danhTinhToi == null) return;
        try { File.WriteAllText(tepXacNhan, danhTinhToi, new UTF8Encoding(false)); } catch (Exception) { /* không ghi được: người dọn sẽ giữ khóa */ }
    }
    static string danhTinhToi = null;  // "<pid>-<taoUs>" của trợ giúp

    // Kết thúc mọi tiến trình còn trong Job rồi CHỜ tới khi Job thật sự rỗng (ActiveProcesses = 0), tối đa 10 giây.
    // Rỗng => báo "job-rong" cho app VÀ ghi tệp xác nhận <tệp khóa>.job-rong chứa danh tính trợ giúp: nếu app đã chết, người dọn
    // khóa sau dùng tệp này làm bằng chứng (ActiveProcesses tính MỌI tiến trình từng vào Job, kể cả cháu mất liên hệ cha).
    static bool DonJob(IntPtr job, uint ma)
    {
        TerminateJobObject(job, ma);
        IntPtr buf = Marshal.AllocHGlobal(64);
        try
        {
            for (int i = 0; i < 200; i++)
            {
                int ra;
                if (!QueryInformationJobObject(job, JobObjectBasicAccountingInformation, buf, 48, out ra)) break;
                int dangChay = Marshal.ReadInt32(buf, 40); // JOBOBJECT_BASIC_ACCOUNTING_INFORMATION.ActiveProcesses
                if (dangChay == 0)
                {
                    GhiXacNhan();
                    BaoCao("{\"suKien\":\"job-rong\"}");
                    return true;
                }
                System.Threading.Thread.Sleep(50);
            }
        }
        finally { Marshal.FreeHGlobal(buf); }
        BaoCao("{\"suKien\":\"job-khong-rong\"}");
        return false;
    }
}
