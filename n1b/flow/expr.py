"""Biểu thức {{ … }}. Không dùng eval(): phân tích bằng ast rồi chỉ tính các phép trong danh sách cho phép, dữ liệu chỉ
truy cập theo khoá, không chạm được thuộc tính Python."""
from __future__ import annotations

import ast
import json
import math
import operator as op
import random
import re
import time
from datetime import datetime
from urllib.parse import quote

MAX = 200_000                   # chữ dài nhất 1 phép tính được tạo ra


class ExprError(ValueError):
    pass


def number(v, d=None):
    if isinstance(v, bool):
        return int(v)
    if isinstance(v, (int, float)):
        return v
    s = re.sub(r"[^\d.,\-]", "", str(v or ""))
    if re.fullmatch(r"-?\d{1,3}([.,]\d{3})+", s):               # 1.234.567 / 1,234,567
        s = re.sub(r"[.,]", "", s)
    elif "," in s and "." in s:                                  # dấu đứng sau là dấu thập phân
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    else:
        s = s.replace(",", ".")
    try:
        f = float(s)
        return int(f) if f.is_integer() else f
    except ValueError:
        return d


def text(v) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return v if isinstance(v, str) else json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else str(v)


def _regex(v, pat, group=0):
    if len(str(pat)) > 300:
        raise ExprError("Mẫu tìm quá dài")
    m = re.search(str(pat), text(v)[:20_000])
    return m.group(int(group)) if m and int(group) <= (m.re.groups or 0) else None


def _date(v=None, fmt="dd/MM/yyyy HH:mm"):
    d = datetime.fromtimestamp(float(v)) if isinstance(v, (int, float)) and v else datetime.now()
    for a, b in (("yyyy", "%Y"), ("MM", "%m"), ("dd", "%d"), ("HH", "%H"), ("mm", "%M"), ("ss", "%S")):
        fmt = str(fmt).replace(a, b)
    return d.strftime(fmt)


def _at(v, i):
    try:
        return v[i]
    except (IndexError, KeyError, TypeError):
        return None


FUNCS = {
    "upper": lambda v: text(v).upper(), "lower": lambda v: text(v).lower(), "trim": lambda v: text(v).strip(),
    "title": lambda v: text(v).title(), "number": number, "text": text,
    "length": lambda v: len(v) if isinstance(v, (str, list, dict)) else 0,
    "first": lambda v: _at(v, 0), "last": lambda v: _at(v, -1),
    "join": lambda v, s=", ": str(s).join(text(x) for x in v) if isinstance(v, list) else text(v),
    "split": lambda v, s="\n": [x.strip() for x in text(v).split(str(s) or "\n") if x.strip()],
    "lines": lambda v: [x.strip() for x in text(v).splitlines() if x.strip()],
    "replace": lambda v, a, b="": text(v).replace(str(a), str(b))[:MAX],
    "slice": lambda v, a=0, b=None: (v if isinstance(v, (str, list)) else text(v))[int(a):None if b is None else int(b)],
    "default": lambda v, d="": d if v in (None, "", [], {}) else v,
    "round": lambda v, n=0: round(number(v, 0), int(n)) if int(n) else round(number(v, 0)),
    "floor": lambda v: math.floor(number(v, 0)), "abs": lambda v: abs(number(v, 0)),
    "min": lambda *a: min(a[0] if len(a) == 1 and isinstance(a[0], list) else a),
    "max": lambda *a: max(a[0] if len(a) == 1 and isinstance(a[0], list) else a),
    "sum": lambda v: sum(number(x, 0) for x in v) if isinstance(v, list) else number(v, 0),
    "json": lambda v: json.loads(v) if isinstance(v, str) else json.dumps(v, ensure_ascii=False),
    "keys": lambda v: list(v) if isinstance(v, dict) else [],
    "unique": lambda v: list({text(x): x for x in v}.values()) if isinstance(v, list) else v,
    "sort": lambda v: sorted(v, key=lambda x: (0, x, "") if isinstance(x, (int, float)) else (1, 0, text(x))) if isinstance(v, list) else v,
    "pluck": lambda v, k: [x.get(k) for x in v if isinstance(x, dict)] if isinstance(v, list) else [],
    "regex": _regex, "urlencode": lambda v: quote(text(v), safe=""), "date": _date,
    "random": lambda a=0, b=None: random.choice(a) if isinstance(a, list) and a else random.randint(int(number(a, 0)), int(number(b, 100))),
    "pick": lambda *a: random.choice(a[0].split("|") if len(a) == 1 and isinstance(a[0], str) else a[0] if len(a) == 1 and isinstance(a[0], list) else a),
    "now": lambda: time.time(),
}


def _add(a, b):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a + b
    if isinstance(a, list) and isinstance(b, list):
        return a + b
    return (text(a) + text(b))[:MAX]


def _num2(f):
    def g(a, b):
        x, y = number(a), number(b)
        if x is None or y is None:
            raise ExprError("Phép tính cần 2 số")
        return f(x, y)
    return g


def _cmp(f):
    def g(a, b):
        if not (isinstance(a, str) and isinstance(b, str)):
            x, y = number(a), number(b)
            if x is not None and y is not None:
                return f(x, y)
        return f(text(a), text(b))
    return g


def _eq(a, b):
    if type(a) is type(b):
        return a == b
    if isinstance(a, bool) or isinstance(b, bool) or a is None or b is None:
        return text(a) == text(b) and (a is None) == (b is None)
    return text(a) == text(b)


_BIN = {ast.Add: _add, ast.Sub: _num2(op.sub), ast.Mult: _num2(op.mul), ast.Div: _num2(op.truediv),
        ast.FloorDiv: _num2(op.floordiv), ast.Mod: _num2(op.mod)}
_CMP = {ast.Eq: _eq, ast.NotEq: lambda a, b: not _eq(a, b), ast.Lt: _cmp(op.lt), ast.LtE: _cmp(op.le), ast.Gt: _cmp(op.gt),
        ast.GtE: _cmp(op.ge), ast.In: lambda a, b: text(a) in b if isinstance(b, str) else a in (b or []),
        ast.NotIn: lambda a, b: text(a) not in b if isinstance(b, str) else a not in (b or [])}
_CONST = {"true": True, "false": False, "null": None, "True": True, "False": False, "None": None}
_STR = re.compile(r"('(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\")")


def _py(src: str) -> str:
    """Cách viết quen tay kiểu JavaScript -> Python: $json, &&, ||, !, ===."""
    out = []
    for i, part in enumerate(_STR.split(src)):
        if i % 2 == 0:
            part = part.replace("===", "==").replace("!==", "!=").replace("&&", " and ").replace("||", " or ")
            part = re.sub(r"!(?!=)", " not ", part)
            part = re.sub(r"\$([A-Za-z_]\w*)", r"_S_\1", part)
        out.append(part)
    return " ".join("".join(out).split("\n")).strip()


class _Eval:
    def __init__(self, scope: dict):
        self.scope, self.n = scope, 0

    def run(self, n):
        self.n += 1
        if self.n > 2000:
            raise ExprError("Biểu thức quá dài")
        t = type(n)
        if t is ast.Expression:
            return self.run(n.body)
        if t is ast.Constant:
            if isinstance(n.value, (str, int, float, bool, type(None))):
                return n.value
        elif t is ast.Name:
            if n.id.startswith("_S_"):
                k = n.id[3:]
                if k in self.scope:
                    return self.scope[k]
                raise ExprError(f"Không có ${k}")
            if n.id in _CONST:
                return _CONST[n.id]
            if n.id in self.scope.get("legacy", {}):
                return self.scope["legacy"][n.id]
            if n.id in self.scope.get("vars", {}):
                return self.scope["vars"][n.id]
            raise ExprError(f"Không có “{n.id}”")
        elif t is ast.Attribute:
            v = self.run(n.value)
            if isinstance(v, dict):
                return v.get(n.attr)
            if n.attr == "length" and isinstance(v, (str, list)):
                return len(v)
            return None
        elif t is ast.Subscript:
            v = self.run(n.value)
            if isinstance(n.slice, ast.Slice):
                a = [None if x is None else int(self.run(x)) for x in (n.slice.lower, n.slice.upper)]
                return v[a[0]:a[1]] if isinstance(v, (str, list)) else None
            k = self.run(n.slice)
            if isinstance(v, dict):
                return v.get(k, v.get(text(k)))
            return _at(v, int(number(k, 0))) if isinstance(v, (list, str)) else None
        elif t is ast.BinOp:
            if type(n.op) is ast.BitOr:                          # giá trị | hàm   hoặc   giá trị | hàm(tham số)
                r = n.right
                if type(r) is ast.Name:
                    return self.call(r.id, [self.run(n.left)])
                if type(r) is ast.Call and type(r.func) is ast.Name and not r.keywords:
                    return self.call(r.func.id, [self.run(n.left)] + [self.run(a) for a in r.args])
            elif type(n.op) in _BIN:
                try:
                    return _BIN[type(n.op)](self.run(n.left), self.run(n.right))
                except ZeroDivisionError:
                    raise ExprError("Chia cho 0") from None
        elif t is ast.UnaryOp:
            v = self.run(n.operand)
            if type(n.op) is ast.Not:
                return not v
            if type(n.op) is ast.USub:
                return -number(v, 0)
        elif t is ast.BoolOp:
            v = None
            for x in n.values:
                v = self.run(x)
                if bool(v) != (type(n.op) is ast.And):
                    return v
            return v
        elif t is ast.Compare:
            a = self.run(n.left)
            for o, r in zip(n.ops, n.comparators):
                b = self.run(r)
                if type(o) not in _CMP:
                    raise ExprError("Phép so sánh không hỗ trợ")
                if not _CMP[type(o)](a, b):
                    return False
                a = b
            return True
        elif t is ast.IfExp:
            return self.run(n.body) if self.run(n.test) else self.run(n.orelse)
        elif t is ast.Call and type(n.func) is ast.Name and not n.keywords:
            return self.call(n.func.id, [self.run(a) for a in n.args])
        elif t is ast.List:
            return [self.run(x) for x in n.elts]
        elif t is ast.Dict:
            return {text(self.run(k)): self.run(v) for k, v in zip(n.keys, n.values) if k is not None}
        raise ExprError("Biểu thức có phần không hỗ trợ")

    def call(self, name, args):
        f = FUNCS.get(name)
        if not f:
            raise ExprError(f"Không có hàm {name}")
        try:
            return f(*args)
        except ExprError:
            raise
        except Exception as e:
            raise ExprError(f"{name}: {e}") from e


def evaluate(src: str, scope: dict):
    if len(src) > 5000:
        raise ExprError("Biểu thức quá dài")
    try:
        tree = ast.parse(_py(src), mode="eval")
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        raise ExprError(f"Viết chưa đúng: {src.strip()[:80]}") from None
    return _Eval(scope).run(tree)


_TAG = re.compile(r"\{\{(.+?)\}\}(?!\})", re.S)


def render(v, scope: dict):
    """Chữ có {{ }} -> giá trị. Cả ô chỉ là 1 biểu thức thì giữ nguyên kiểu (danh sách, số…)."""
    if not isinstance(v, str) or "{{" not in v:
        return v
    m = _TAG.match(v.strip())
    if m and m.end() == len(v.strip()):
        return evaluate(m.group(1), scope)
    return _TAG.sub(lambda x: text(evaluate(x.group(1), scope)), v)


def test(cond: dict, scope: dict, exists=None) -> bool:
    """1 điều kiện {l, op, r}. exists(bộ chọn) hỏi trang web."""
    o = cond.get("op") or "eq"
    a = render(cond.get("l", ""), scope)
    if o in ("exists", "nexists"):
        return bool(exists and exists(text(a))) == (o == "exists")
    if o == "empty":
        return a in (None, "", [], {})
    if o == "nempty":
        return a not in (None, "", [], {})
    if o in ("true", "false"):
        return (a not in (None, "", 0, False, "false", "0", [], {})) == (o == "true")
    b = render(cond.get("r", ""), scope)
    if o in ("contains", "ncontains"):
        hit = text(b).lower() in text(a).lower() if not isinstance(a, list) else any(_eq(x, b) for x in a)
        return hit == (o == "contains")
    if o == "starts":
        return text(a).lower().startswith(text(b).lower())
    if o == "ends":
        return text(a).lower().endswith(text(b).lower())
    if o == "regex":
        return _regex(a, b) is not None
    if o in ("eq", "ne"):
        return _eq(a, b) == (o == "eq")
    if o in ("gt", "ge", "lt", "le"):
        x, y = number(a), number(b)
        if x is None or y is None:
            raise ExprError(f"Không so sánh được “{text(a)[:40]}” với “{text(b)[:40]}”: cần số")
        return {"gt": x > y, "ge": x >= y, "lt": x < y, "le": x <= y}[o]
    raise ExprError("Phép so sánh không hỗ trợ")


def test_all(conds: list, mode: str, scope: dict, exists=None) -> bool:
    if not conds:
        raise ExprError("Chưa đặt điều kiện nào")
    return (any if mode == "any" else all)(test(c, scope, exists) for c in conds)
