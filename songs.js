const songsterr = 'https://www.songsterr.com/a/wsa/';
const cover = id => `https://cdn-images.dzcdn.net/images/cover/${id}/250x250-000000-80-0-0.jpg`;

export const SONGS = [
  {
    id: 'wish', title: 'Wish You Were Here', artist: 'Pink Floyd', album: 'Wish You Were Here',
    youtube: 'K6qj09OHvjw',
    videoLesson: { id: 'yDY6y8llnA0', label: 'JustinGuitar lesson' },
    root: 7, mode: 'major', bpm: 60, tuning: 'standard',
    artworkUrl: cover('cb029c785b8d0cd624ddee9d4127ceff'),
    chart: `${songsterr}pink-floyd-wish-you-were-here-chords-s153`,
    sections: { 'Intro shapes': ['Em7', 'G', 'A7sus4'], 'Verse progression': ['C', 'D', 'Am', 'G', 'D', 'C', 'Am', 'G'] },
  },
  {
    id: 'californication', title: 'Californication', artist: 'Red Hot Chili Peppers', album: 'Californication',
    youtube: 'YlUKcNNmywk',
    root: 9, mode: 'minor', bpm: 96, tuning: 'standard',
    artworkUrl: cover('5e61e8290a4d1d64ca58920656c9602d'),
    chart: `${songsterr}red-hot-chili-peppers-californication-chords-s439`,
    sections: { Intro: ['Am', 'F'], 'Chorus progression': ['C', 'G', 'D', 'Am'] },
    note: 'The solo moves away from A minor. Check the full chart when you reach that section.',
  },
  {
    id: 'seven', title: 'Seven Nation Army', artist: 'The White Stripes', album: 'Elephant',
    youtube: '0J2QdDbelmY',
    root: 4, mode: 'minor', bpm: 124, tuning: 'standard',
    artworkUrl: cover('370483b6b448fafeeff053a1556467da'),
    chart: `${songsterr}white-stripes-seven-nation-army-chords-s265`,
    sections: { 'Power-chord practice': ['E5', 'G5', 'D5', 'C5', 'B5'], 'Pre-chorus shapes': ['G5', 'A5'] },
    note: 'The recording uses a pitch shifter for the low riff. Check the tab for section-specific setup.',
  },
  {
    id: 'smoke', title: 'Smoke on the Water', artist: 'Deep Purple', album: 'Machine Head',
    youtube: '_zO6lWfvM0g',
    root: 7, mode: 'minor', bpm: 112, tuning: 'standard',
    artworkUrl: cover('dc8cb2cafee167b6dfec80763407c78b'),
    chart: `${songsterr}deep-purple-smoke-on-the-water-chords-s329`,
    sections: { 'Verse shapes': ['G5', 'F5'], 'Chorus shapes': ['C5', 'A♭5', 'G5'] },
    note: 'Try G blues for the riff’s D♭ and hear how it pulls toward D.',
  },
  {
    id: 'being-so-normal', title: 'Being So Normal', artist: 'Peach Pit', album: 'Being So Normal',
    youtube: '3jxiD3Up3mw',
    videoAlternate: { id: 'tPVduVv5tIU', label: 'Peach Pit · Audiotree Live' },
    videoLesson: { id: 'U1TIoF3r0Hs', label: 'WiredSnoopy lead lesson' },
    root: 6, mode: 'minor', bpm: 74, tuning: 'standard',
    artworkUrl: cover('bba6a36362d56c1cee5c5281dc0a3971'),
    catalog: { label: 'MusicBrainz', url: 'https://musicbrainz.org/recording/f2841117-91ef-4222-a3b1-d83777efacbd' },
    keySources: [
      { label: 'Beatport', url: 'https://www.beatport.com/track/being-so-normal/20873346', root: 6, mode: 'minor', bpm: 74, note: 'Studio release. Lists G♭ minor, the same pitches as F♯ minor.' },
      { label: 'GTR Institute', url: 'https://gtr.institute/songs/peach-pit/being-so-normal', root: 6, mode: 'minor', bpm: 148, note: 'The same pulse counted at double time. The chart also gives a 74 BPM half-time feel.' },
      { label: 'ChordGitar.in', url: 'https://chordgitar.in/en/artist/peach-pit/peach-pit-being-so-normal', root: 9, mode: 'major', bpm: 110, note: 'Alternative interpretation. A major shares its notes with F♯ natural minor.' },
    ],
    chordSources: [
      { label: 'GTR Institute', url: 'https://gtr.institute/songs/peach-pit/being-so-normal', sections: { Verse: ['F♯m', 'C♯7', 'D', 'A', 'F♯m', 'D', 'A', 'C♯7'], Chorus: ['D', 'A', 'C♯7'] } },
      { label: 'E-Chords', url: 'https://www.e-chords.com/chords/peach-pit/being-so-normal', sections: { 'Verse shapes': ['F♯m', 'C♯7', 'D', 'A'], 'Chorus shapes': ['D', 'A', 'C♯7'] } },
      { label: 'ChordGitar.in', url: 'https://chordgitar.in/en/artist/peach-pit/peach-pit-being-so-normal', note: 'Capo 2 arrangement. Open the chart for its fingerings.' },
    ],
  },
  {
    id: 'grace', title: 'Amazing Grace', artist: 'Traditional', album: 'Simple guitar arrangement',
    root: 7, mode: 'major', bpm: 76, tuning: 'standard',
    sections: { 'Simple accompaniment': ['G', 'C', 'G', 'D', 'G', 'C', 'G', 'D', 'G'] },
  },
  {
    id: 'ode', title: 'Ode to Joy', artist: 'Ludwig van Beethoven', album: 'Simple guitar arrangement',
    root: 0, mode: 'major', bpm: 96, tuning: 'standard',
    sections: { 'Simple accompaniment': ['C', 'G', 'C', 'G', 'C', 'G', 'C', 'F', 'G', 'C'] },
  },
];
