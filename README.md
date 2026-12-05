# Fretless

Fretless is a local electric guitar practice workspace. Search for a recording and explore its likely key on a playable fretboard.

## Run locally

With Node.js 20 or newer, run this from the project folder:

```powershell
npm ci
node server.mjs
```

Open [http://127.0.0.1:5174](http://127.0.0.1:5174). No API key is required. Set `PORT` before starting if you need a different port.

## Deploy to Vercel

Import the repository from its root. The checked-in configuration runs `npm run build`, serves the site from `dist`, and deploys the three catalog endpoints from `api/`. Vercel uses an in-memory catalog cache per instance.

## Practice

- Search by title and artist, or start with a built-in song. Select the recording you want if the catalog returns multiple versions.
- Successful searches and key lookups are cached locally for 24 hours, including across server restarts. Empty results are cached for 15 minutes.
- Use **Play** for song search, the fretboard, video, tabs, chords, and recordings. Open **Tuner** to set a preset and semitone shift and tune each string.
- Open **Settings** to set fretboard tuning, range, labels, note sound, audio input and monitoring, recording folder, and song sources.
- Use the video icon in the fretboard toolbar to start or close YouTube playback. If the original upload blocks embedding, a labeled live performance or lesson plays when available. **Settings → Change YouTube link** lets you load a different video.
- Select a chord shape to hear the voicing and highlight its chord tones. Use the original practice phrase to try the scale in context.
- Use the folder icon in **Tab** to open a complete Guitar Pro, MusicXML, or plain-text tab. Choose a track when the score has multiple fretted instruments. Files stay on your device.
- Press **Record** in **Play → Recordings**. Takes are numbered and kept in your browser. Choose a take to play, download, or remove it from the browser. Choose your guitar interface and an optional folder for automatic local exports in **Settings**.
- Use the external-link icons for published tabs and chord charts. Traditional arrangements have complete melody tabs built in. Other built-in exercises are labeled **Scale exercise**.
- Open **Settings → Source details** to see the recording, key, tab, and chord sources. Use the source selectors to compare available estimates and arrangements. Search links find more published options when an exact tab or chart is unavailable in the app.
- If a key is missing or sounds off, set the root and scale yourself or estimate the key from a local audio file. Audio files are processed by the browser and stay on your device.

Online search uses [Deezer](https://www.deezer.com/), [MusicBrainz](https://musicbrainz.org/doc/MusicBrainz_API), and [Song Finder](https://songfinder.dev/developers). Key estimates use Song Finder and [AcousticBrainz](https://acousticbrainz.org/). Search queries and recording IDs are sent to these services. The embedded player contacts YouTube when a video loads. Example songs and manual scale selection work offline. Published tabs and chord charts open at their source, and Google search is available for unverified songs.

The score viewer uses [alphaTab](https://www.alphatab.net/). The local [Material Symbols](https://developers.google.com/fonts/docs/material_symbols) icon font is distributed under the license in `icons-LICENSE.txt`.
