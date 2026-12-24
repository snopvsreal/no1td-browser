"""Danh mục khối của Quy trình. Mỗi khối: nhóm, tên, biểu tượng (nét 24×24), tham số, cổng ra. Giao diện vẽ form từ đây,
máy chạy đọc tham số theo cùng khoá -> thêm khối = thêm 1 mục ở đây + 1 hàm do_<loại> ở runner.py."""
from __future__ import annotations

GROUPS = {"trigger": "Bắt đầu", "nav": "Trình duyệt", "act": "Thao tác", "wait": "Chờ", "data": "Lấy dữ liệu",
          "logic": "Rẽ nhánh, lặp", "tool": "Xử lý, kết nối", "note": "Ghi chú"}


def P(k, label, t="text", ph="", d="", **kw):
    return {"k": k, "label": label, "t": t, "ph": ph, "d": d, **kw}


SEL = P("sel", "Phần tử", "sel", "button:has-text(\"Đăng\") hoặc #id")
FRAME = P("frame", "Nằm trong iframe", "text", "iframe#ten", adv=1)
TIMEOUT = P("timeout", "Chờ tối đa (giây)", "num", d="30", adv=1)
OPS = {"eq": "bằng", "ne": "khác", "contains": "có chứa", "ncontains": "không chứa", "starts": "bắt đầu bằng", "ends": "kết thúc bằng",
       "gt": "lớn hơn", "ge": "lớn hơn hoặc bằng", "lt": "nhỏ hơn", "le": "nhỏ hơn hoặc bằng", "empty": "trống", "nempty": "không trống",
       "true": "là đúng", "false": "là sai", "regex": "khớp mẫu", "exists": "có trên trang", "nexists": "không có trên trang"}
OPS_UNARY = ("empty", "nempty", "true", "false", "exists", "nexists")
MAIN = [("main", "")]


def N(group, name, icon, params=(), outs=None, sub="", kw=""):
    return {"group": group, "name": name, "icon": icon, "params": list(params), "outs": outs if outs is not None else MAIN, "sub": sub, "kw": kw}


NODES = {
    "start": N("trigger", "Bắt đầu", "M13 3 5 14h6l-1 7 8-11h-6z", [
        P("vars", "Biến", "vars")], sub="", kw="trigger bien variable"),

    "goto": N("nav", "Mở địa chỉ", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", [
        P("url", "Địa chỉ", ph="https://"),
        P("until", "Coi là xong khi", "select", d="domcontentloaded", opts={"domcontentloaded": "Trang hiện nội dung", "load": "Tải xong hình ảnh", "networkidle": "Mạng ngừng tải"}, adv=1),
        P("timeout", "Chờ tối đa (giây)", "num", d="60", adv=1)], sub="{url}", kw="navigate url link"),
    "new_tab": N("nav", "Mở tab mới", "M3 5h18v14H3zM3 9h18M12 11.5v5M9.5 14h5", [P("url", "Địa chỉ", ph="Để trống = tab trống")], sub="{url}"),
    "switch_tab": N("nav", "Chuyển tab", "M4 8h12M12 4l4 4-4 4M20 16H8M12 12l-4 4 4 4", [
        P("by", "Chọn tab", "select", d="last", opts={"last": "Tab mở sau cùng", "url": "Địa chỉ có chứa", "title": "Tiêu đề có chứa", "index": "Theo số thứ tự"}),
        P("value", "Giá trị", show={"by": ["url", "title", "index"]}), TIMEOUT], sub="{value}"),
    "close_tab": N("nav", "Đóng tab", "M3 5h18v14H3zM3 9h18M9.5 11.5l5 5M14.5 11.5l-5 5", [
        P("which", "Đóng", "select", d="cur", opts={"cur": "Tab đang dùng", "others": "Mọi tab khác"})]),
    "back": N("nav", "Quay lại, tới", "M9 6l-6 6 6 6M3 12h18", [P("dir", "Hướng", "select", d="back", opts={"back": "Quay lại trang trước", "forward": "Tới trang sau"})]),
    "reload": N("nav", "Tải lại trang", "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"),
    "dialog": N("nav", "Trả lời hộp thoại", "M4 5h16v11H9l-5 4zM8 9h8M8 12h5", [
        P("act", "Khi trang hiện hộp thoại", "select", d="accept", opts={"accept": "Bấm Đồng ý", "dismiss": "Bấm Huỷ"}),
        P("text", "Chữ điền vào", show={"act": ["accept"]})], kw="alert confirm prompt"),
    "cookie": N("nav", "Cookie", "M21 12a9 9 0 1 1-9-9 3 3 0 0 0 3 3 3 3 0 0 0 3 3 3 3 0 0 0 3 3zM8 10h.01M10 15h.01M15 14h.01", [
        P("act", "Việc", "select", d="get", opts={"get": "Lấy cookie", "set": "Nạp cookie", "clear": "Xoá cookie"}),
        P("domain", "Tên miền có chứa", ph="facebook.com", show={"act": ["get", "clear"]}),
        P("cookies", "Cookie (JSON hoặc Netscape)", "area", show={"act": ["set"]})], sub="{domain}"),

    "click": N("act", "Bấm chuột", "M6 3l12 9-5 1 3 6-2.5 1.2-3-6L6 18z", [
        SEL, P("button", "Nút chuột", "select", d="left", opts={"left": "Trái", "right": "Phải", "middle": "Giữa"}),
        P("count", "Số lần bấm", "num", d="1"), P("newtab", "Chuyển sang tab mới nếu có", "bool"), FRAME, TIMEOUT], sub="{sel}", kw="click nhan"),
    "type": N("act", "Gõ chữ", "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8", [
        SEL, P("text", "Nội dung", "area", "{{ $vars.noi_dung }}"),
        P("clear", "Xoá chữ cũ trước", "bool", d="1"), P("enter", "Bấm Enter sau khi gõ", "bool"),
        P("speed", "Tốc độ", "select", d="human", opts={"human": "Như người gõ", "fast": "Dán ngay"}),
        P("rand", "Lấy ngẫu nhiên 1 phần, ngăn bằng |", "bool", adv=1), FRAME, TIMEOUT], sub="{text}", kw="nhap input fill"),
    "press": N("act", "Bấm phím", "M5 5h14v14H5zM9 15l3-6 3 6M10 13h4", [P("key", "Phím", ph="Enter, Control+A, Tab", d="Enter"), P("times", "Số lần", "num", d="1")], sub="{key}"),
    "hover": N("act", "Rê chuột", "M8 11V5a1.5 1.5 0 0 1 3 0v5M11 10V8.5a1.5 1.5 0 0 1 3 0V11M14 11v-1a1.5 1.5 0 0 1 3 0v5c0 3.5-2 6-5.5 6S7 19 5.500 16L4 13.500a1.500 1.500 0 0 1 2.600-1.500L8 14", [SEL, FRAME, TIMEOUT], sub="{sel}"),
    "select": N("act", "Chọn trong danh sách", "M4 5h16v14H4zM8 10l4 4 4-4", [
        SEL, P("by", "Chọn theo", "select", d="value", opts={"value": "Giá trị", "label": "Chữ hiện ra", "index": "Số thứ tự"}), P("value", "Mục cần chọn"), FRAME, TIMEOUT], sub="{value}", kw="dropdown option"),
    "check": N("act", "Đánh dấu ô", "M4 4h16v16H4zM8 12l3 3 5-6", [SEL, P("on", "Trạng thái", "select", d="1", opts={"1": "Bật", "0": "Tắt"}), FRAME, TIMEOUT], sub="{sel}", kw="checkbox radio tick"),
    "scroll": N("act", "Cuộn trang", "M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4", [
        P("to", "Cuộn", "select", d="px", opts={"px": "Theo số px", "el": "Tới phần tử", "end": "Tới cuối trang", "top": "Lên đầu trang"}),
        P("px", "Số px (âm = lên)", "num", d="800", show={"to": ["px"]}), P("times", "Số lần", "num", d="1", show={"to": ["px", "end"]}),
        {**SEL, "show": {"to": ["el"]}}, FRAME], sub="{px}{sel}"),
    "drag": N("act", "Kéo thả", "M5 9V5h4M15 5h4v4M19 15v4h-4M9 19H5v-4M9 12h6M12 9v6", [
        {**SEL, "label": "Phần tử kéo"}, P("to", "Thả vào", "sel", "#dich"), FRAME, TIMEOUT], sub="{sel}"),
    "upload": N("act", "Tải file lên", "M12 16V4M7 9l5-5 5 5M4 20h16", [
        {**SEL, "label": "Ô chọn file hoặc nút mở hộp chọn"}, P("files", "File (mỗi dòng 1 file)", "area", "D:\\anh\\1.jpg"), FRAME, TIMEOUT], sub="{files}"),
    "download": N("act", "Tải file về", "M12 4v12M7 11l5 5 5-5M4 20h16", [
        {**SEL, "label": "Nút tải"}, P("name", "Tên file lưu", ph="Để trống = tên gốc"), FRAME, P("timeout", "Chờ tối đa (giây)", "num", d="120", adv=1)], sub="{name}"),

    "wait": N("wait", "Chờ", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2", [P("min", "Từ (giây)", "num", d="1"), P("max", "Tới (giây)", "num", d="3")], sub="{min} – {max} giây", kw="delay sleep"),
    "wait_sel": N("wait", "Chờ phần tử", "M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M12 9v3.500l2 1.500", [
        SEL, P("state", "Tới khi", "select", d="visible", opts={"visible": "Hiện ra", "hidden": "Biến mất", "attached": "Có trong trang"}), FRAME, {**TIMEOUT, "adv": 0}], sub="{sel}"),
    "wait_url": N("wait", "Chờ địa chỉ", "M9 15l6-6M10 6l1-1a4 4 0 0 1 6 6l-1 1M14 18l-1 1a4 4 0 0 1-6-6l1-1", [P("url", "Địa chỉ có chứa", ph="/thanh-cong"), {**TIMEOUT, "adv": 0}], sub="{url}"),
    "wait_load": N("wait", "Chờ trang tải xong", "M12 3v4M12 17v4M3 12h4M17 12h4M5.600 5.600l2.900 2.900M15.500 15.500l2.900 2.900M5.600 18.400l2.900-2.900M15.500 8.500l2.900-2.900", [
        P("until", "Mức", "select", d="load", opts={"domcontentloaded": "Hiện nội dung", "load": "Xong hình ảnh", "networkidle": "Mạng ngừng tải"}), {**TIMEOUT, "adv": 0}]),

    "get": N("data", "Lấy nội dung", "M5 4h14v16H5zM9 8h6M9 12h6M9 16h3", [
        SEL, P("what", "Lấy", "select", d="text", opts={"text": "Chữ", "attr": "Thuộc tính", "value": "Giá trị ô nhập", "html": "HTML", "count": "Số phần tử", "exists": "Có hay không"}),
        P("attr", "Tên thuộc tính", ph="href", show={"what": ["attr"]}),
        P("many", "Lấy mọi phần tử khớp", "bool", show={"what": ["text", "attr", "value", "html"]}),
        P("name", "Lưu vào biến", ph="tieu_de"), FRAME, TIMEOUT], sub="{sel}", kw="scrape extract text"),
    "scrape": N("data", "Lấy danh sách", "M4 5h16v14H4zM4 10h16M4 14.500h16M9.500 10v9", [
        {**SEL, "label": "Mỗi dòng là phần tử", "ph": ".san-pham"}, P("fields", "Cột", "fields"), P("limit", "Tối đa (0 = hết)", "num", d="0"),
        P("name", "Lưu vào biến", ph="danh_sach"), FRAME, TIMEOUT], sub="{sel}", kw="scrape table list"),
    "page_info": N("data", "Thông tin trang", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01", kw="title url tieu de dia chi"),
    "screenshot": N("data", "Chụp màn hình", "M4 7h4l1.500-2h5L16 7h4v12H4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", [
        P("name", "Tên file", d="anh"), P("area", "Vùng chụp", "select", d="view", opts={"view": "Phần đang thấy", "full": "Cả trang", "el": "1 phần tử"}),
        {**SEL, "show": {"area": ["el"]}}, FRAME], sub="{name}"),
    "eval": N("data", "Chạy JavaScript", "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14", [P("code", "Mã chạy trong trang", "code", "document.title"), P("name", "Lưu vào biến")], kw="js code script"),

    "if": N("logic", "Nếu", "M4 12h5M9 12l5-6h6M9 12l5 6h6M17.500 3.500 20 6l-2.500 2.500M17.500 15.500 20 18l-2.500 2.500", [
        P("mode", "Đúng khi", "select", d="all", opts={"all": "Mọi điều kiện đều đúng", "any": "Có ít nhất 1 điều kiện đúng"}), P("conds", "Điều kiện", "conds")],
        [("true", "Đúng"), ("false", "Sai")], kw="if dieu kien"),
    "switch": N("logic", "Chọn nhánh", "M4 12h4M8 12V5h12M8 12h12M8 12v7h12M17.500 2.500 20 5l-2.500 2.500M17.500 9.500 20 12l-2.500 2.500M17.500 16.500 20 19l-2.500 2.500", [
        P("cases", "Nhánh", "cases")], [("else", "Còn lại")], kw="switch case"),
    "loop": N("logic", "Lặp", "M4 12a8 8 0 0 1 14-5.300L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.300L4 15M4 20v-5h5", [
        P("mode", "Lặp", "select", d="times", opts={"times": "Số lần cố định", "list": "Từng mục trong danh sách", "elements": "Từng phần tử trên trang", "while": "Khi điều kiện còn đúng"}),
        P("times", "Số lần", "num", d="3", show={"mode": ["times"]}),
        P("list", "Danh sách", "area", "{{ $json }} hoặc mỗi dòng 1 mục", show={"mode": ["list"]}),
        {**SEL, "show": {"mode": ["elements"]}},
        P("cmode", "Đúng khi", "select", d="all", opts={"all": "Mọi điều kiện đều đúng", "any": "Có ít nhất 1 điều kiện đúng"}, show={"mode": ["while"]}),
        P("conds", "Điều kiện", "conds", show={"mode": ["while"]}),
        P("limit", "Tối đa (lượt)", "num", d="100", show={"mode": ["list", "elements", "while"]})],
        [("loop", "Mỗi lượt"), ("done", "Xong")], kw="loop for each repeat"),
    "break": N("logic", "Thoát vòng lặp", "M14 4H5v16h9M10 12h10M17 8.500l3.500 3.500-3.500 3.500", outs=[]),
    "continue": N("logic", "Sang lượt kế", "M5 6l6 6-6 6M12 6l6 6-6 6M20 5v14", outs=[]),
    "repeat": N("logic", "Quay lại N lần", "M9 14l-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-3", [P("times", "Số lần quay lại", "num", d="3")], [("back", "Quay lại"), ("done", "Xong")], sub="{times} lần"),
    "random": N("logic", "Rẽ ngẫu nhiên", "M3 7h4l10 10h4M17 21l4-4-4-4M3 17h4l3-3M14 10l3-3h4M17 3l4 4-4 4", [P("weights", "Tỉ lệ từng nhánh", ph="50, 30, 20", d="50, 50")], [], sub="{weights}"),
    "flow": N("logic", "Gọi quy trình khác", "M3 3h7v5H3zM14 16h7v5h-7zM6.500 8v5h11v3", [P("flow", "Quy trình", "flow")], kw="subflow"),
    "stop": N("logic", "Kết thúc", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9h6v6H9z", [
        P("status", "Kết quả", "select", d="ok", opts={"ok": "Thành công", "error": "Báo lỗi"}), P("msg", "Lời nhắn")], outs=[], sub="{msg}", kw="end dung"),

    "set": N("tool", "Đặt biến", "M4 20h4L19 9l-4-4L4 16zM13 7l4 4", [P("vars", "Biến", "pairs")], kw="variable edit fields"),
    "read_file": N("tool", "Đọc file", "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6", [
        P("file", "File .txt, .csv, .xlsx, .json", ph="D:\\du-lieu\\danh-sach.xlsx"),
        P("pick", "Lấy", "select", d="all", opts={"all": "Mọi dòng", "profile": "1 dòng cho mỗi hồ sơ, theo thứ tự", "random": "1 dòng ngẫu nhiên"}),
        P("name", "Lưu vào biến", ph="dong")], sub="{file}", kw="excel csv txt"),
    "write_file": N("tool", "Ghi vào file", "M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9 14h6", [
        P("file", "File trong thư mục kết quả", ph="ket-qua.csv", d="ket-qua.csv"),
        P("mode", "Ghi", "select", d="row", opts={"row": "Thêm 1 dòng", "rows": "Thêm cả danh sách", "text": "Thêm 1 dòng chữ"}),
        P("vars", "Cột", "pairs", show={"mode": ["row"]}), P("list", "Danh sách", ph="{{ $json }}", d="{{ $json }}", show={"mode": ["rows"]}),
        P("text", "Nội dung", "area", show={"mode": ["text"]})], sub="{file}", kw="excel csv save"),
    "http": N("tool", "Gọi API", "M4 8h11M12 5l3 3-3 3M20 16H9M12 13l-3 3 3 3", [
        P("method", "Kiểu", "select", d="GET", opts={x: x for x in ("GET", "POST", "PUT", "PATCH", "DELETE")}), P("url", "Địa chỉ", ph="https://api"),
        P("via", "Gửi từ", "select", d="local", opts={"local": "Máy này, không qua proxy hồ sơ", "page": "Trang đang mở, qua proxy hồ sơ"}),
        P("headers", "Header", "pairs"),
        P("btype", "Nội dung gửi", "select", d="json", opts={"json": "JSON", "form": "Form", "text": "Chữ"}, show={"method": ["POST", "PUT", "PATCH", "DELETE"]}),
        P("body", "Nội dung", "code", '{"ten": "{{ $profile.name }}"}', show={"method": ["POST", "PUT", "PATCH", "DELETE"]}),
        P("name", "Lưu vào biến"), P("timeout", "Chờ tối đa (giây)", "num", d="30", adv=1)], sub="{url}", kw="http request webhook"),
    "profile": N("tool", "Cập nhật hồ sơ", "M3 4h18v16H3zM8.500 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM5.500 17c.500-2 5.500-2 6 0M15 9h3M15 13h3", [
        P("act", "Việc", "select", d="tag", opts={"tag": "Thêm thẻ", "untag": "Bỏ thẻ", "note": "Thêm vào ghi chú", "setnote": "Thay ghi chú", "group": "Chuyển nhóm"}),
        P("value", "Giá trị")], sub="{value}", kw="tag note the ghi chu nhom"),
    "log": N("tool", "Ghi nhật ký", "M4 6h16M4 12h16M4 18h10", [P("msg", "Nội dung"), P("level", "Mức", "select", d="info", opts={"info": "Thông tin", "warn": "Cảnh báo", "error": "Lỗi"})], sub="{msg}"),

    "sticky": N("note", "Ghi chú", "M5 4h14v11l-5 5H5zM14 20v-5h5", [P("text", "Nội dung", "area")], outs=[]),
}


def outs(node: dict) -> list[tuple[str, str]]:
    """Cổng ra thật của 1 khối (vài khối có số cổng theo tham số)."""
    t, p = node["type"], node.get("params") or {}
    o = [tuple(x) for x in NODES[t]["outs"]]
    if t == "switch":
        o = [(f"c{i}", c.get("name") or f"Nhánh {i + 1}") for i, c in enumerate(p.get("cases") or [])] + o
    if t == "random":
        o = [(f"r{i}", f"{w:g}%") for i, w in enumerate(weights(p.get("weights")))]
    if node.get("onError") == "branch" and o:
        o.append(("error", "Lỗi"))
    return o


def weights(v) -> list[float]:
    from .expr import number
    w = [max(0.0, float(number(x, 0))) for x in str(v or "").split(",") if x.strip()][:10]
    w = w or [50.0, 50.0]
    s = sum(w) or 1
    return [round(x * 100 / s, 1) for x in w]


def public() -> dict:
    """Danh mục gửi cho giao diện."""
    return {"groups": GROUPS, "nodes": NODES, "ops": OPS, "unary": OPS_UNARY}
