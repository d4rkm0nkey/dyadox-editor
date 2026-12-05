# AI

Dyadox comes with **no AI of its own**. You connect your own, locally or with the provider of your choice. The docs only leave your computer if you set it up that way yourself.

## Connecting

1. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> opens the AI assistant on the right.
2. The first time it asks for the connection. Any interface that speaks like OpenAI works:

| Provider | Address | Note |
|---|---|---|
| Ollama | `http://localhost:11434/v1` | local and free, model e.g. `qwen3:8b` |
| LM Studio | `http://localhost:1234/v1` | local and free, start the server in LM Studio |
| OpenAI | `https://api.openai.com/v1` | needs an API key |
| Company proxy | address from your admin | |

3. **Test connection** checks it and lists the models.

The connection is stored in `~/.config/dyadox/ai.json`, so **not** in the docs folder. That way the key never ends up in the repository via Git. The browser never gets to see the key.

## What the AI can do

The AI gets targeted tools instead of the whole docs: it can search and read pages, follow links and change pages. Ask, for example:

- “Where does it say how to write a timeline?”
- “Add a bar chart with the months May to July to the page Numbers.”
- “Summarize the page Keyboard in five points.”

## Review or Auto

<columns>
  <card title="Review" tone="info">Every change by the AI first appears as a comparison (before/after). You accept or discard it.</card>
  <card title="Auto">Changes are applied immediately. <kbd>Ctrl</kbd>+<kbd>Z</kbd> takes them back.</card>
</columns>
