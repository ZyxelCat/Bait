# Локальная LLM (Ollama, офлайн)
- **Основная: `ollama/qwen3-1.7b-reasoning-local`** — НЕ менять без явного запроса. num_ctx 24576, output 4096, `tool_call: false`, timeout 240000, chunkTimeout 60000. `qwen2.5-3b-local` — ручной резерв.
- Порт 11435 (`OLLAMA_HOST`). Не отвечает → `Start-Process "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe" -ArgumentList serve -WindowStyle Hidden`.
