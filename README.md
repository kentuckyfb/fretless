# Fretless

An electric guitar practice app. Find a song, see which notes fit on the fretboard, and record yourself playing along.

![Fretless Play view with song search, a labeled fretboard, metronome, recorder, video, and chords in Phosphor Green](docs/screenshots/play.png)

## Getting started

1. **Play** — Search for a song or choose a key yourself. Explore the fretboard, play chord shapes, and practice with the selected song’s YouTube video. The video opens paused.
2. **Practice** — Choose a finger exercise (chromatic, spider, rotating, crawl, diagonal, trills, stretch), a scale or arpeggio drill in any key and position, a fretboard drill, or **Free play**. Finger numbers show on the board and steps. Turn on **Listen** to follow your playing with pitch and cents. **Wait** advances when you play the note. **Tempo** moves with the metronome after a one-bar count-in and scores each note. The metronome has tap tempo, time signatures, subdivisions, loop, a guide tone and a speed trainer. Press **Space** to start or stop; the arrows step through the drill without an audio input.
3. **Tuner** — Connect your guitar input, choose a tuning, and pluck one string at a time.
4. **Record** — Connect your guitar from the left side of the recording timeline, then press the red record button. Takes are saved in your browser. Click the waveform to seek or use the download button to export the take.

In **Play**, turn on the waveform button or start recording to see detected pitches. **Auto string** highlights a fret when the detected pitch has one possible position. For single-string practice, select the string you’re playing. The cyan dot then shows its fret for that pitch in your selected tuning. Keep the strings still for a moment when connecting an input. Recordings capture your selected input, so use headphones to keep speaker sound out of a microphone.

**Song tab** shows built-in melodies and chord voicings for available song sections. To display your own arrangement, paste text tablature or import a Guitar Pro, MusicXML, or text file. Fretless remembers it for that song in this browser. Timed scores can follow the video.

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
