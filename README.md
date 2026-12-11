# Fretless

An electric guitar practice app. Find a song, see which notes fit on the fretboard, and record yourself playing along.

![Fretless Play view with song search, a labeled fretboard, metronome, recorder, tab, and chords in Phosphor Green](docs/screenshots/play.png)

## Getting started

1. **Play** — Search for a song or choose a key yourself. Explore the fretboard, play chord shapes, and open a YouTube video. Use **Song tab** to open the published arrangement or import a tab file.
2. **Tuner** — Connect your guitar input, choose a tuning, and pluck one string at a time.
3. **Record** — Choose your input under **Settings → Audio and recording**, then press the red record button in **Play**. Takes are saved in your browser and can be downloaded.

In **Play**, use the waveform button to see the notes you’re playing and an estimated chord. Highlights show possible frets for those pitches. Recordings capture your selected input, so use headphones to keep speaker sound out of a microphone.

With a YouTube video open, set **Start** and **End** for the section you’re practicing. Press **Space** or the play button beneath the video for a four-beat count-in. Press it again to reset and pause.

![Phosphor Green tuner showing the low E string in tune](docs/screenshots/tuner.png)

## Run locally

Install Node.js 20 or newer, then run these commands from the project folder.

```sh
npm ci
npm start
```

Open [Fretless on localhost](http://127.0.0.1:5174/). No API key is needed.

The score viewer uses [alphaTab](https://www.alphatab.net/). The Material Symbols license is in [icons-LICENSE.txt](icons-LICENSE.txt).
