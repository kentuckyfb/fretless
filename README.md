# Fretless

An electric guitar practice app. Find a song, see which notes fit on the fretboard, and record yourself playing along.

![Fretless Play view with song search, a labeled fretboard, metronome, recorder, tab, and chords in Phosphor Green](docs/screenshots/play.png)

## Getting started

1. **Play** — Search for a song or choose a key yourself. Explore the fretboard, play chord shapes, and open a YouTube video. Use **Song tab** to open the published arrangement or import a tab file.
2. **Tuner** — Connect your guitar input, choose a tuning, and pluck one string at a time.
3. **Record** — Connect your guitar from the left side of the recording timeline, then press the red record button. Takes are saved in your browser. Click the waveform to seek or use the download button to export the take.

In **Play**, use the waveform button to highlight detected notes and see an estimated chord. Recording also highlights one possible fingering for the notes you play, with the scale visible for reference. Recordings capture your selected input, so use headphones to keep speaker sound out of a microphone.

With a YouTube video open, adjust its volume below the player and set **Start** and **End** for the section you’re practicing. Press **Space** or the play button beneath the video for a four-beat count-in. Press it again to pause and return to Start. Fretless saves the current take when the video rewinds during practice. Choose **Keep recording** under **Settings → Audio and recording → On video rewind** for a continuous take.

To see a tab move with YouTube, use **Song tab → Import tab** with a matching Guitar Pro or MusicXML file. Where available, use **Download tab → Guitar Pro** on Songsterr. Fretless remembers the imported tab for that song in your browser. **Follow video** tracks playback and rewinds, and **Tab starts** aligns the first measure. Text tabs display without timing.

![Phosphor Green tuner showing the low E string in tune](docs/screenshots/tuner.png)

## Run locally

Install Node.js 20 or newer, then run these commands from the project folder.

```sh
npm ci
npm start
```

Open [Fretless on localhost](http://127.0.0.1:5174/). No API key is needed.

The score viewer uses [alphaTab](https://www.alphatab.net/). The Material Symbols license is in [icons-LICENSE.txt](icons-LICENSE.txt).
