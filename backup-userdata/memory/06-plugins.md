# Плагины — КРИТИЧНО
- opencode грузит КАЖДЫЙ `.ts` в `~/.config/opencode/plugins/` как плагин: нужен экспорт-функция; модуль без неё → падает ВЕСЬ каталог (voice.ts не грузится). Модули — в `~/.config/opencode/lib/`.
- ⚠️ SyntaxError в плагине НЕ пишется в opencode.log! Проверять: `$env:ELECTRON_RUN_AS_NODE="1"; & "C:\Users\Bite\AppData\Local\Programs\@opencode-aidesktop\OpenCode.exe" <tmp>\imp.mjs` (workdir=`~/.config/opencode`). imp.mjs: `await import("file:///.../plugins/<name>.ts")` + стек.
- Пути в плагинах ТОЛЬКО через `join(homedir(), ...)` (одиночные обратные слэши теряются).
