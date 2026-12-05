# Games folder

Each game is a self-contained HTML app that opens in the **Games** tab (`#games`). Games cannot touch your documents because they run inside a sandboxed iframe.

## Folder format

```
games/
├─ games.json                 List of game ids shown in the library
├─ shared/
│  ├─ game.css                Optional shared visual styles
│  └─ party.js                Bridge for Party Mode games
├─ tic-tac-toe/
│  ├─ config.json             Metadata and Party Mode support
│  ├─ Icon/icon.svg           Square icon (SVG or PNG)
│  └─ Code/index.html         The game
└─ 2048/
   ├─ config.json
   ├─ Icon/icon.svg
   └─ Code/index.html
```

## Add a game

1. Create `games/<game-id>/Icon/` and `games/<game-id>/Code/`.
2. Put a square icon in `Icon/` and the game in `Code/index.html`.
3. Add `games/<game-id>/config.json`:

```json
{
  "id": "my-game",
  "name": "My Game",
  "description": "One short sentence for the library card.",
  "partyMode": false,
  "maxPlayers": 1,
  "players": "1",
  "accent": "#0b57d0",
  "icon": "Icon/icon.svg",
  "entry": "Code/index.html"
}
```

4. Add the id to `games/games.json`:

```json
{
  "games": ["tic-tac-toe", "connect-four", "2048", "memory", "snake", "cookie-clicker", "my-game"]
}
```

The app reads these files at runtime. If they cannot be fetched (for example when opening `index.html` from `file://`), it falls back to the built-in list in `app.js`.

## Party Mode

Set `"partyMode": true` and `"maxPlayers": 2` in the game config. Only the document owner can start a party, and every participant must be ready before the owner can start the game.

Add the shared bridge before your game script:

```html
<script src="../../shared/party.js"></script>
```

Then use the `DocsParty` API:

```js
DocsParty.init();                 // ask the parent for party context
DocsParty.isParty                 // true when playing in a party
DocsParty.playerIndex             // 0, 1, ...   (-1 for spectators)
DocsParty.isHost                  // true for the document owner
DocsParty.members                 // [{ id, name, playerIndex, ready, color }]
DocsParty.playerName(index)       // display name for a player
DocsParty.playerColor(index)      // color for a player
DocsParty.sendState(state, scores); // broadcast a new authoritative state

DocsParty.on((detail) => {
  // detail.state / detail.scores arrive from the shared room
  // detail.reason is "context" or "state"
  // detail.state is null when the party has not started yet
});
```

Rules for a good Party Mode game:

- Let only the player whose turn it is act (`DocsParty.playerIndex`).
- Call `sendState` after each local move, never after applying a remote state, or the game will echo forever.
- Seed the initial state once, when the party starts and `detail.state` is still empty.
- Keep scores inside the state or pass them as the second `sendState` argument.
- Render spectators as read-only.

`tic-tac-toe` and `connect-four` are complete examples.

## Notes

- Games run inside `<iframe sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-downloads">`.
- Keep games dependency-free and mobile friendly; the player fills the screen on phones.
- `games/shared/game.css` gives a consistent Docs-like surface. Per-game styles can extend it.
