# Fretless

A guitar practice app that runs in the browser. Find a song's key and see it on the fretboard, drill finger exercises and scales with a metronome that listens to you play, tune up, and record takes. It works offline once you've opened it.

![Fretless Play view: song header, fretboard in G major, metronome, recorder, YouTube video, song tab and chord shapes](docs/screenshots/play.png)

## What it does

**Play.** Search for a song, or pick a root and scale yourself. The fretboard shows the scale, with the root and chord tones lit; tap any note on the neck to hear it. The song's YouTube video, tab and chord shapes sit underneath. Set **Start** and **End** to loop a section with a four-beat count-in, and an imported tab follows the video. Turn on the waveform button to see the notes you're playing on the neck as you play.

**Practice.** Pick a drill from the exercise screen:

- **Finger exercises:** chromatic 1-2-3-4, spider, rotating patterns, chromatic crawl, diagonal crossing, trills, wide stretch, open-string skips
- **Scales:** up and down, groups of 3 and 4, thirds, one-string runs, in any key and position (or follow the song's key)
- **Arpeggios:** diatonic triads and tonic arpeggios
- **Fretboard:** find the roots, note finder
- **Free play:** a meter of which scale notes you're using

Choose **All frets** to see the scale from open strings to fret 24. Green marks the roots, amber marks the current step, and a ring shows what comes next. Choose a numbered position to focus on one shape with suggested fingerings.

Turn on **Listen** to follow your guitar through an audio input. You'll see the note it hears, its scale degree and how many cents sharp or flat it is. **Wait** moves on when you play the right note. **Tempo** runs with the metronome after a one-bar count-in and scores each note as a hit or a miss. The metronome has tap tempo, time signatures, subdivisions, loop, a guide tone and a speed trainer. Press **Space** to start or stop, and the arrow keys to step through a drill.

![Fretless Practice view: an up-and-down G major drill with the step sequencer, target and input readouts, score counters and metronome](docs/screenshots/practice.png)

**Tuner.** Connect your input, choose a tuning (or shift it), and pluck one string at a time.

**Record.** Press the jack button in the recorder to connect your guitar, then the red button to record. Takes are kept in your browser. Click the waveform to seek, or download a take. You can load a backing track, monitor your input through headphones, and have a take saved automatically each time the video loops back.

**Settings.** Choose the tuning, fret range, note labels, input, recording folder and which source to use for a song's key, tab and chords.

## Offline and install

After the first visit everything except new searches, key lookups and videos works without a connection: the fretboard, Practice, the metronome, the Tuner, recording and saved takes. Songs and searches you've already opened come back from the cache. An **Offline** badge shows in the header while you're disconnected. Install Fretless from your browser's address bar to open it as an app; when a new version is out, a message offers **Reload**.

## Desktop app

Fretless also runs as a Windows program with its own window, taskbar icon and Start menu entry. Song search and key lookups run inside the app, so there's nothing to start first.

- **Install:** run `release/Fretless-Setup-<version>.exe` (build it with `npm run dist:win`). Windows may warn about an unknown publisher because the installer isn't code-signed; choose **More info → Run anyway**.
- **Try it without installing:** `npm run desktop`.
- **Your data:** settings, saved takes and imported tabs stay between launches, in `%APPDATA%\Fretless`. Uninstalling keeps them.
- **Shortcuts:** F5 reloads, F11 toggles full screen, Ctrl + = / Ctrl + - / Ctrl + 0 zoom.

Building the desktop app needs Node.js 22.12 or newer.

## Run locally

Install Node.js 20 or newer, then from the project folder:

```sh
npm ci
npm start
```

Open <http://127.0.0.1:5174/>. No API keys are needed. Run the tests with `npm test`.

## Deploy

`npm run build` writes the site to `dist/`, and Vercel serves it with the functions in `api/`. Set `SITE_URL` (for example `https://fretless.example`) to add the canonical link, absolute share-image URLs and `sitemap.xml`; on Vercel the production domain is used automatically.

The security headers (Content Security Policy, permissions and framing rules) are defined in `assets.mjs` for the local server and repeated in `vercel.json` for production. `npm test` checks that the two match.

## Credits

Song search uses Deezer and MusicBrainz; key estimates come from Song Finder and AcousticBrainz. Tabs are rendered with [alphaTab](https://alphatab.net). The Material Symbols license is in [icons-LICENSE.txt](icons-LICENSE.txt).
