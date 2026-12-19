# Privacy & security notes

- **No keys, passwords or accounts.** This project has no API keys, tokens, backend, database or login. Run `npm run check:secrets` any time to double-check before you push.
- **Books stay on the reader's device.** Uploaded books, notes, highlights and progress are stored in the browser (IndexedDB). They are never sent to GitHub or any server. `*.epub`, `*.pdf`, `*.nhessbackup` and `*.zip` are listed in `.gitignore` so you do not commit them by mistake.
- **Only the translator uses the internet,** and only after the reader gives consent in the app. It sends the text being translated (not the book file) to MyMemory, with Google Translate as a fallback. The optional email in Settings stays in that person's own browser.
- **Never put secrets in this repo.** A website built from it is public: anything inside the code can be read by anyone. Use GitHub *Secrets* only for server-side tools, and this app does not need any.
