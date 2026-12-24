# Pomodoro
A retro synthwave Pomodoro timer with integrated radio, pixel art animations and customizable focus sessions. Optimized for iPhone.

[Apri Pomodoro](https://nymzero.github.io/Pomodoro/)

## Come si usa

- Scegli un preset in **Durate** oppure imposta i minuti di lavoro, la lunghezza delle pause e il numero di Pomodori per ciclo.
- Tocca **Avvia**. La sessione viene salvata in questo browser. Se riapri la pagina, il timer calcola il tempo rimasto.
- Apri **Radio** per scegliere Pomodoro FM, Pioggia, Synthwave Chill o Lo-Fi Study. Con le decorazioni attive puoi anche toccare la radio accanto al gatto per ascoltare musica a timer fermo.
- Su iPhone, apri il sito in Safari e scegli **Condividi → Aggiungi alla schermata Home**.

Pomodoro FM usa una selezione di nove brani strumentali in rotazione. Il primo caricamento della stazione richiede circa 24 MB. Il lettore di sistema può mostrare fase e avanzamento mentre la radio è attiva. Le funzioni disponibili dipendono dal browser e dal sistema operativo.

Per gli avvisi sonori tieni la pagina in primo piano. Il sito statico non invia notifiche push. Le sessioni restano nel browser in cui le hai avviate.

## Sviluppo

Il sito usa HTML, CSS e JavaScript senza dipendenze di compilazione. Dalla cartella del repository esegui `python3 -m http.server 8000 --bind 127.0.0.1` e apri [localhost](http://127.0.0.1:8000/). Per pubblicarlo su GitHub Pages seleziona il ramo `main` e la cartella `/ (root)`.

Il service worker in `sw.js` risponde alle richieste di intervalli audio con segmenti degli MP3 locali. Le tracce usano frame indipendenti di 384 byte a 48 kHz e 128 kb/s. I file `livelli-*.txt` contengono i livelli delle dieci bande dell'equalizzatore, campionati ogni 48 ms.

## Licenza

Progetto di **NymZero**, distribuito con [licenza MIT](LICENSE). Il carattere Pixelify Sans è distribuito con la [SIL Open Font License](fonts/PixelifySans-OFL.txt).
