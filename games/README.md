# Games folder

Each game is a self-contained HTML app that opens in the **Games** tab (`#games`). Games cannot touch your documents because they run inside a sandboxed iframe.

## Folder format

```
games/
├─ games.json                 Solo and Party Mode game IDs
├─ shared/
│  ├─ game.css                Optional shared visual styles
│  └─ party.js                Bridge for Party Mode games
├─ my-game/
│  ├─ icon.png                Square icon (PNG, JPG, WebP, or SVG)
│  └─ index.html              The game
└─ another-game/
   ├─ icon.jpg
   └─ index.html
```

## Add a game

1. Create `games/<game-id>/` and put the game page at `index.html`. Add an icon named `icon.png`, `icon.jpg`, `icon.webp`, or `icon.svg`.
2. Add the folder ID (the folder name) to `games/games.json`:

```json
{
  "games": ["drive-mad", "poly-track", "snow-rider", "gun-spin", "death-run-3d", "my-game"],
  "partyGames": []
}
```

Use the folder ID in the list; the card name is generated from it (for example, `my-game` becomes “My Game”). The app discovers game folders automatically when the server lists them. The JSON list also supports static hosts such as GitHub Pages, which do not provide folder listings.

## Party Mode

To register a Party Mode game, put its ID in `partyGames` instead of `games`. You do not need to mark every solo game as non-party. Party games are set to a two-player limit. Only the document owner can start a party. Once a second player joins, the owner can start immediately; players do not need a separate ready step.

```json
{
  "games": ["drive-mad", "poly-track"],
  "partyGames": ["my-party-game"]
}
```

The game itself must support the `DocsParty` API below; putting an ID in `partyGames` only enables the library's Party Mode controls.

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
- Party player index 0 is White and player index 1 is Black; the party bridge also provides `detail.status` (`lobby` or `playing`).

The existing game folders are single-player examples.

## Notes

- Games run inside `<iframe sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-downloads">`.
- Keep games dependency-free and mobile friendly; the player fills the screen on phones.
- `games/shared/game.css` gives a consistent Docs-like surface. Per-game styles can extend it.
- Run the site through a local HTTP server to load `games/games.json`; direct `file://` opening uses the built-in fallback game list.
