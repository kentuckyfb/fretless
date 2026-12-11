# Fretless

An electric guitar practice app. Find a song, see which notes fit on the fretboard, and record yourself playing along.

![Fretless Play view with song search, a labeled fretboard, metronome, recorder, video, and chords in Phosphor Green](docs/screenshots/play.png)

## Getting started

1. **Play** — Search for a song or choose a key yourself. Explore the fretboard, play chord shapes, and practice with the selected song’s YouTube video. The video opens paused.
2. **Tuner** — Connect your guitar input, choose a tuning, and pluck one string at a time.
3. **Record** — Connect your guitar from the left side of the recording timeline, then press the red record button. Takes are saved in your browser. Click the waveform to seek or use the download button to export the take.

In **Play**, use the waveform button to see detected pitches and an estimated chord. Recording highlights every fretboard position that matches the detected pitches. Audio cannot identify which matching string and fret you physically played. Recordings capture your selected input, so use headphones to keep speaker sound out of a microphone.

With a YouTube video open, adjust its volume below the player and set **Start** and **End** for the section you’re practicing. Press **Space** or the play button beneath the video for a four-beat count-in. Press it again to pause and return to Start. Fretless saves the current take when the video rewinds during practice. Choose **Keep recording** under **Settings → Audio and recording → On video rewind** for a continuous take.

![Phosphor Green tuner showing the low E string in tune](docs/screenshots/tuner.png)

## Run locally

Install Node.js 20 or newer, then run these commands from the project folder.

```sh
npm ci
npm start
```

Open [Fretless on localhost](http://127.0.0.1:5174/). No API key is needed.

The Material Symbols license is in [icons-LICENSE.txt](icons-LICENSE.txt).
