# Sara: your AI companion for Windows

Sara is a desktop AI companion that talks with you by voice and sees you through the camera. She works on your PC for you.

- **Voice calls** in Hindi, English, Hinglish, Odia and more, with moods and a personality (companion or professional assistant).
- **Sees you**: recognises saved faces, notices smiles, laughter, sadness and anger, and guards your PC from strangers.
- **Works for you**: researches the web, builds premium websites (React, MERN), opens apps and files, browses, and sets reminders.
- **Watches your Gmail** (IMAP): tells you about new personal mail and finds or reads any mail you ask for. She replies (SMTP) only when you tell her to, and only after you press Allow on the full text.
- **Learns your office work**: show her a task once and explain each step (by voice or in a small box on the screen). She then does it herself, link by link through a sheet, switching tabs on her own, and shows you a card before every save.
- **Extras**: live gold, silver and currency rates, weather, News TV and singing.
- **Animated HUDs**: Reactor, Orb, Wave, Threads, Gyro, Console and Iris, each with its own power-on animation.

## Install (one click)

1. Download **Sara-Setup.exe** from [Releases](https://github.com/Mohan-Kumar-Dalei/sarha-ai-assistant/releases/latest) and run it.
   - Windows may warn that the app is new. Click **More info**, then **Run anyway**.
   - The installer brings everything Sara needs: her own MongoDB database, Python, Node.js and the face models.
2. On first start, paste your **Gemini API key** (free from https://aistudio.google.com/apikey).
   - Optionally add an **OpenRouter API key** (https://openrouter.ai/settings/keys): a backup brain for research and websites.
   - Optionally also paste a **Pinecone API key** for long-term memory.
   - Optionally connect **Gmail** with your address and a Google [app password](https://myaccount.google.com/apppasswords) (needs 2-Step Verification). To do it later, go to Settings → Mail.
3. Allow the mic and say "Hi Sara".
   - Want another name for her? Change it in Settings → You → Her name.

For the phone app, you also need a free ngrok account. See Settings → Phone.

## Build the installer yourself

```powershell
npm install
python -m venv ai\.venv
ai\.venv\Scripts\pip install -r ai\requirements.txt
node scripts/bundle-extras.mjs <mongodb-windows-x86_64-*.zip> <node-v*-win-x64.zip>
npm run dist
```

The installer is written to `release/Sara-Setup.exe`. `phone/build.ps1` builds the Android app; raise `versionCode` and `versionName` in `phone/AndroidManifest.xml` first. Every release needs `Sara-Setup.exe`, `Sara-Setup.exe.blockmap`, `latest.yml`, `Sara-Phone.apk` and `Sara-Phone.txt`: older PC versions and the phone app find their updates from these files. For development, run `npm run app`; it uses a MongoDB on `127.0.0.1:27017` and your key in `ai/.env`.

## Landing page

The website is in `site/` (React + Tailwind). On Netlify, connect this repo; `netlify.toml` builds `site/` for you.

## Project layout

| Folder | What it is |
| --- | --- |
| `electron/` | Desktop app: window, tray, PC control, projects |
| `client/` | The interface (React + Vite): HUDs, chat, camera, face recognition |
| `server/` | Local Node server: chat history, memories, reminders |
| `ai/` | Python AI server: Gemini Live voice, research, website builder |
| `phone/` | Android companion app |
| `brand/` | Logo and icons |
| `site/` | Landing page (React + Tailwind) |
| `scripts/` | Packs Python, MongoDB and Node.js for the installer |

## Privacy

Nothing personal is stored in this repository. API keys, chats, faces and logs live only in your local `.data` folder, which is never uploaded. The Gmail app password is encrypted with Windows' own key store. Any mail Sara checks, reads or tells you about is sent to Google Gemini, like the rest of your talk.
