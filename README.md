# Sara: your AI companion for Windows

Sara is a desktop AI companion that talks with you by voice and sees you through the camera. She works on your PC for you.

- **Voice calls** in Hindi, English, Hinglish, Odia and more, with moods and a personality (companion or professional assistant).
- **Sees you**: recognises saved faces, notices smiles, laughter, sadness and anger, and guards your PC from strangers.
- **Works for you**: researches the web, builds premium websites (React, MERN), opens apps and files, browses, and sets reminders.
- **Extras**: live gold, silver and currency rates, weather, News TV and singing.
- **Animated HUDs**: Reactor, Orb, Wave, Threads, Gyro, Console and Iris, each with its own power-on animation.

## What you need

- Windows 10 or 11 (64-bit)
- A free Google Gemini API key from https://aistudio.google.com/apikey. Each user uses their own key.
- Optional: a free Brave Search API key, for better web research.

## Run from source

```powershell
npm install
python -m venv ai\.venv
ai\.venv\Scripts\pip install -r ai\requirements.txt
npm run app
```

For now you also need MongoDB running locally (`mongodb://127.0.0.1:27017`), and your key set as `GEMINI_API_KEY`. A Windows installer with a first-run setup screen is coming, so you won't need either of these. Your chats, memories and saved faces stay on your own PC.

## Project layout

| Folder | What it is |
| --- | --- |
| `electron/` | Desktop app: window, tray, PC control, projects |
| `client/` | The interface (React + Vite): HUDs, chat, camera, face recognition |
| `server/` | Local Node server: chat history, memories, reminders |
| `ai/` | Python AI server: Gemini Live voice, research, website builder |
| `phone/` | Android companion app |
| `brand/` | Logo and icons |

## Privacy

Nothing personal is stored in this repository. API keys, chats, faces and logs live only in your local `.data` folder, which is never uploaded.
