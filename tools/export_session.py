# -*- coding: utf-8 -*-
"""Экспорт сессии opencode в текстовый файл: переписка + код файлов проекта.

    python -X utf8 tools/export_session.py <session_id|last> <выходной .txt>
"""
import sqlite3
import os
import sys
import json
import datetime

SESSION = sys.argv[1] if len(sys.argv) > 1 else "last"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.environ["USERPROFILE"], "Desktop", "session.txt")
DB = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.environ["USERPROFILE"], ".local", "share", "opencode", "opencode.db")
TOOL_LIMIT = 4000  # символов результата инструмента (остальное помечается как обрезанное)

con = sqlite3.connect("file:%s?mode=ro" % DB.replace("\\", "/"), uri=True)
cur = con.cursor()

if SESSION == "last":
    SESSION = cur.execute(
        "select id from session_v2 order by time_updated desc limit 1"
    ).fetchone()[0]

sess = cur.execute(
    "select id, title, directory, directory, agent, model, time_created, time_updated, tokens_input, tokens_output from session_v2 where id=?",
    (SESSION,),
).fetchone()
if not sess:
    print("сессия не найдена:", SESSION)
    sys.exit(1)

sid, title, directory, _dir2, agent, model, t_create, t_update, tin, tout = sess


def model_title(raw):
    if not raw:
        return ""
    try:
        m = json.loads(raw) if isinstance(raw, str) else raw
        if isinstance(m, dict):
            prov = m.get("providerID") or ""
            mid = m.get("id") or ""
            return (prov + "/" + mid) if prov and mid else (mid or prov or raw)
    except Exception:
        pass
    return str(raw)


def when(ms):
    if not ms:
        return "?"
    return datetime.datetime.fromtimestamp(ms / 1000).strftime("%d.%m.%Y %H:%M:%S")


# ---------------- файлы кода ----------------
FILES = [
    ("build.bat", "запуск сборки двойным кликом (меню)"),
    ("tools/build.js", "сам инструмент пересборки дистрибутивов"),
    ("launcher/main.js", "главный процесс окна: запуск, докачка, настройки, темы"),
    ("launcher/config.js", "пути и настройки приложения"),
    ("launcher/components.js", "загрузчик компонентов (движок, голос, офис)"),
    ("launcher/components.json", "манифест компонентов: ссылки, sha256, размеры"),
    ("launcher/ui/index.html", "окно чата: разметка и 10 цветовых тем"),
    ("launcher/ui/app.js", "логика окна: чат, темы, настройки, история"),
    ("installer/bait.iss", "Inno Setup: Base и Full установщики"),
    ("tools/pack.ps1", "сборка папки dist\\Bait"),
    ("tools/sign.ps1", "самоподписанный сертификат и подпись exe"),
    ("tools/make-installers.ps1", "сборка установщиков"),
    ("tools/make-portable.ps1", "портативная папка и zip"),
    ("tools/test-fallback.js", "тест перебора источников загрузки"),
    ("A7-REPORT.md", "отчёт A7: Base как скелет с докачкой"),
    ("README.md", "описание проекта"),
]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ---------------- переписка ----------------
lines = []
w = lines.append

w("=" * 78)
w("БАЙТ — ПЕРЕПИСКА СЕССИИ И КОД")
w("=" * 78)
w("")
w("Сессия:      %s" % (title or "(без названия)"))
w("Идентификатор: %s" % sid)
w("Каталог:     %s" % (directory or ""))
w("Агент:       %s" % (agent or ""))
w("Модель:      %s" % model_title(model))
w("Начата:      %s" % when(t_create))
w("Обновлена:   %s" % when(t_update))
w("Токенов:     вход %s, выход %s" % (tin or 0, tout or 0))
w("Экспорт:     %s" % datetime.datetime.now().strftime("%d.%m.%Y %H:%M:%S"))
w("")
w("Что внутри: вся переписка (сообщения пользователя и ответы Байта целиком),")
w("вызовы инструментов с аргументами и результатами (результаты длиннее %d символов" % TOOL_LIMIT)
w("обрезаны), сжатия контекста. Внутренние рассуждения модели не включены.")
w("В конце файла — полный текущий код ключевых файлов проекта.")
w("")
w("=" * 78)
w("ЧАСТЬ 1. ПЕРЕПИСКА")
w("=" * 78)
w("")

rows = list(
    cur.execute(
        "select type, time_created, data from session_message where session_id=? order by seq", (sid,)
    )
)

count_user = count_bot = count_tool = 0
for mtype, tcr, data in rows:
    try:
        obj = json.loads(data)
    except Exception:
        continue

    if mtype == "user":
        text = obj.get("text")
        if isinstance(text, list):
            text = "\n".join(str(x) for x in text)
        if not text:
            text = (obj.get("metadata") or {}).get("displayText") or ""
        files = obj.get("files") or []
        w("")
        w("-" * 78)
        w("[ПОЛЬЗОВАТЕЛЬ]  %s" % when(tcr))
        w("-" * 78)
        w(text.strip())
        if files:
            w("")
            w("(приложены файлы: %s)" % ", ".join(str(f) for f in files))
        count_user += 1
        continue

    if mtype == "compaction":
        summary = obj.get("summary") or ""
        w("")
        w("-" * 78)
        w("[СЖАТИЕ КОНТЕКСТА]  %s" % when(tcr))
        w("-" * 78)
        w(summary.strip())
        continue

    if mtype != "assistant":
        continue

    md = obj.get("model") or {}
    model_name = "%s/%s" % (md.get("providerID", ""), md.get("id", ""))
    wrote_header = False
    for c in obj.get("content") or []:
        ctype = c.get("type")
        if ctype == "text":
            body = (c.get("text") or "").strip()
            if not body:
                continue
            if not wrote_header:
                w("")
                w("-" * 78)
                w("[БАЙТ]  %s   (%s)" % (when(tcr), model_name))
                w("-" * 78)
                wrote_header = True
                count_bot += 1
            w(body)
            w("")
        elif ctype == "tool":
            st = c.get("state") or {}
            name = c.get("name") or "?"
            inp = st.get("input")
            status = st.get("status") or ""
            if not wrote_header:
                w("")
                w("-" * 78)
                w("[БАЙТ]  %s   (%s)" % (when(tcr), model_name))
                w("-" * 78)
                wrote_header = True
                count_bot += 1
            w("  -> инструмент: %s   [%s]" % (name, status))
            if inp is not None:
                try:
                    arg = json.dumps(inp, ensure_ascii=False)
                except Exception:
                    arg = str(inp)
                w("     аргументы: %s" % arg)
            parts = st.get("content") or []
            res = []
            for p in parts:
                if isinstance(p, dict) and p.get("type") == "text":
                    res.append(p.get("text") or "")
            if res:
                text = "\n".join(res).strip()
                if len(text) > TOOL_LIMIT:
                    text = text[:TOOL_LIMIT] + "\n     … (обрезано, всего %d символов)" % len(text)
                w("     результат:")
                for ln in text.split("\n"):
                    w("       " + ln)
            count_tool += 1
            w("")

# ---------------- код ----------------
w("")
w("=" * 78)
w("ЧАСТЬ 2. КОД ФАЙЛОВ ПРОЕКТА (текущее состояние на диске)")
w("=" * 78)

for rel, note in FILES:
    full = os.path.join(ROOT, rel)
    w("")
    w("")
    w("#" * 78)
    w("# ФАЙЛ: %s" % rel)
    w("# Что это: %s" % note)
    if not os.path.exists(full):
        w("# (файла нет на диске)")
        w("#" * 78)
        continue
    size = os.path.getsize(full)
    w("# Размер: %d байт" % size)
    w("#" * 78)
    w("")
    try:
        with open(full, "r", encoding="utf-8", errors="replace") as f:
            w(f.read().rstrip("\n"))
    except Exception as e:
        w("(не удалось прочитать: %s)" % e)

w("")
w("=" * 78)
w("КОНЕЦ ФАЙЛА")
w("=" * 78)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8-sig", newline="\r\n") as f:
    f.write("\n".join(lines))

print("сообщений в базе:", len(rows))
print("  пользователь:", count_user, " ответов Байта:", count_bot, " вызовов инструментов:", count_tool)
print("файлов кода:", len(FILES))
print("записано:", OUT, "%.1f МБ" % (os.path.getsize(OUT) / 1048576))
con.close()
