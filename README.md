# Pomodoro

A retro synthwave Pomodoro timer with built-in radio, pixel art animations, and customizable focus sessions. Designed for iPhone in portrait and landscape. The app interface is in Italian.

[Open Pomodoro](https://nymzero.github.io/Pomodoro/)

## Getting started

1. Open **Durate** (Durations) to choose a preset or set your focus time, break lengths, and number of Pomodoros per cycle.
2. Tap **Avvia** (Start). If you close the page, reopen it in the same browser to pick up where you left off. The timer calculates how much time is left using the saved end time.
3. Open **Radio** to choose Pomodoro FM, Pioggia (Rain), Synthwave Chill, or Lo-Fi Study. Turn on **Decorazioni** (Decorations) and tap the radio next to the cat to listen even when the timer is idle.

Enable **Avvia lavoro e pause in automatico** in **Durate** to alternate focus sessions and breaks automatically. After the long break, a new cycle starts immediately. Tap **Pausa** to pause the timer at any point.

On iPhone, open the site in Safari and choose **Share → Add to Home Screen** for quick access.

## Audio and notifications

Pomodoro FM plays nine instrumental tracks in rotation. On GitHub Pages, the player starts with a small section of the mix. A complete rotation uses about 24 MB. While the radio is playing, your device’s media controls may show the current phase and timer progress. Support varies by browser and operating system.

During short and long breaks, the lock screen artwork switches to a turquoise moonlit scene. The station cover returns when the next focus session starts. The operating system chooses the background color and may keep the previous tint.

Keep the page in the foreground with the volume up to hear end-of-session alerts. The static site does not send push notifications. Sessions are stored locally in the browser where you started them.

## Privacy

Pomodoro keeps the timer, display preferences and last station in your browser. The app has no analytics or accounts. GitHub Pages receives requests for the site and its assets, including audio. A content security policy limits page resources to the same origin and allows local audio blobs. The page omits the HTTP referrer.

To clear saved preferences and sessions, remove site data for this origin in your browser. This may also remove data from other projects hosted on the same origin.

## Development

Pomodoro uses HTML, CSS, and JavaScript. No build step is required. From the repository root, run

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the local site](http://127.0.0.1:8000/) in your browser. To deploy with GitHub Pages, select **Deploy from a branch** in **Settings → Pages**, then choose the `main` branch and the `/ (root)` folder.

The service worker in `sw.js` serves audio byte ranges from the bundled MP3 files to match the length of each timer phase. The FM stream requests 12-second blocks and shares them across playback and seek requests. Browsers can play the original MP3 directly during a service worker update. On servers that ignore byte ranges, the worker falls back to the full file. The tracks use independent 384-byte frames at 48 kHz and 128 kb/s. The `livelli-*.txt` files store levels for the ten equalizer bands, sampled every 48 ms.

## License

Created by **NymZero** and released under the [MIT License](LICENSE). The Pixelify Sans typeface is distributed under the [SIL Open Font License](fonts/PixelifySans-OFL.txt).
