# Twenty-One

A browser-based Twenty-One game with Story, AI difficulty, and local pass-and-play modes. It also includes local leaderboards, card cosmetics, original trump-card powers, image submissions with admin approval, and player profile controls.

## Run locally

From this directory, run:

```sh
python3 -m http.server 4173
```

Open `http://127.0.0.1:4173` on the same computer. The loopback address `127.0.0.1` always refers to the device that opens it, so it will not open on a separate tablet or phone.

To publish the game, open the repository's **Settings → Pages**, choose **Deploy from a branch**, select `main` and `/(root)`, then save. Once Pages finishes building, open `https://charliecarter120-rgb.github.io/twenty-one-game/`.

Game profiles, submissions, and leaderboard data use that browser's local storage. The admin passcode (`808911`) is client-side and is for local demonstration only; it is not suitable for protecting a public site.
