<<<<<<< HEAD
# Docs

A standalone, local-first document editor with a familiar Docs-style layout. New documents start blank as “Untitled document.” It is built with plain HTML, CSS, and JavaScript, so it runs as a static site with no build step, server, or dependencies.

> Docs is an independent project. It is not affiliated with or endorsed by Google.

## Features

- Rich-text editing with headings, lists, checklists, alignment, indentation, links, tables, images, and page breaks
- Font family, 1-96 pt font sizes, text color, highlight color, line spacing, and paragraph spacing
- Document tabs with add, rename, duplicate, delete, and per-tab content and comments
- Document outline generated from the active tab's headings
- Find and replace with match highlighting
- Comments anchored to selected text
- Autosave to browser local storage, plus version history (up to 12 recent versions)
- Multiple local documents with search, open, copy, rename, move, and delete
- Docs home with recent documents and one-click blank-document creation
- Page setup for Letter, A4, Legal, and Tabloid, portrait or landscape, margins, and page color
- Zoom controls, print layout toggle, ruler with draggable margins, and full screen
- Live shared rooms with room codes, an invite link, Editor/Viewer roles, participant presence, and owner controls
- Typing, formatting, tabs, and titles sync live; Viewers get a read-only document
- Party Mode for supported games: lobby, ready-up, synchronized play, scores, and leaderboard
- Recently played games, per-game favorites that can be toggled from game cards or the player, and a favorites filter
- Commands typed in the document (`#help`, `#games`, `#share`, `#join CODE`, `#leave`)
- Downloads as HTML, plain text, or Word-compatible `.doc`, plus legacy self-contained share links
- Import `.html` and `.txt` files, paste or drop images, and print documents

## Run locally

Because the site is fully static, you can open `index.html` directly. For the best results (and to match GitHub Pages), serve the folder over HTTP:

```powershell
# Any static server works. For example, with Python:
python -m http.server 8080
```

Then visit <http://localhost:8080>.

## Publish with Here.now

Run `.\linkgen.ps1` from the project folder in PowerShell to publish the current site or update its existing Here.now URL. The script publishes the app, game files, and assets; it does not publish `.git`, `README.md`, or `supabase.sql`. It reads the API key from `%USERPROFILE%\.herenow\credentials`, keeps deployment state under `%USERPROFILE%\.herenow\sites`, and never puts the API key in the website.

Use `.\linkgen.ps1 -DryRun` to inspect the files and sizes without publishing. Despite its filename, this script is only a deployment helper; the in-app Link Generator has been removed.

## Publish with GitHub Pages

1. Create a new GitHub repository (for example, `paper-docs`).
2. Upload the **contents of this folder** to the repository root. The repository root should contain `index.html`, `styles.css`, `app.js`, `favicon.svg`, `assets/`, and this README.
3. In the repository, open **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Select the `main` branch and the `/ (root)` folder, then save.
6. GitHub will publish the site at `https://<your-username>.github.io/<repository>/` after a short delay.

The included `.nojekyll` file tells GitHub Pages to serve the files as-is. All asset paths are relative, so the site works from a repository subpath.

## Sharing and live rooms

Open **Share**, choose the access new people get, and select **Create room**. You get a short room code and an invite link.

- **Editor** can change the document, tabs, and title.
- **Viewer** can read and scroll but cannot edit.
- The owner can change the default access, change each person's role, remove people, or close the room.
- Anyone can join with the room code, the invite link, or by typing `#join CODE` in the document.
- `#leave` returns to your own copy and stops live sync.

Without configuration, rooms use `localStorage` plus `BroadcastChannel`. That demo mode syncs **between tabs and windows in the same browser** and is useful for testing.

### Accounts and cross-device rooms/parties with Supabase

The account button in the top-right opens display-name/password sign-in and account creation. The same Supabase project powers accounts, profiles, and live room/party synchronization. Supabase Auth requires email internally, so the app maps each unique display name to a private, deterministic alias; users never need to enter or confirm an email address.

1. Create a free project at <https://supabase.com>.
2. Open the **SQL editor** and run [`supabase.sql`](supabase.sql). This creates the `rooms`, `profiles`, friends, and party-invitation tables, policies, functions, and the grants the API needs. If you ran an older copy, run the latest file again — the grants are what fix `permission denied for table rooms (42501)`.
3. In **Authentication → Providers**, make sure Email is enabled and turn off **Confirm email**. The app uses internal email aliases that cannot receive confirmation messages, so confirmation must be disabled.
4. In **Project settings → API**, copy the **Project URL** (for example `https://your-project.supabase.co`, with no `/rest/v1/` suffix) and the **anon public** or **publishable** key.
5. Paste them into `config.js`:

```js
window.PAPERDOCS_CONFIG = {
  supabaseUrl: "https://your-project.supabase.co",
  supabaseAnonKey: "your-anon-public-key",
  pollMs: 1400,
  heartbeatMs: 9000,
  appName: "Docs",
  supportEmail: ""
};
```

The room row stores the shared document, member presence, roles, and party state as JSON. This is what lets people join the same party from different devices. Writes use an optimistic `revision` check so two editors do not silently overwrite each other; on a conflict the client retries with the latest row.

Create an account or sign in with a display name and password. Names are unique across devices, case-insensitively, through both Supabase Auth's alias uniqueness and the `profiles` table. A profile picture is optional and can be changed later. Until `supabase.sql` has been run, profiles are saved on that device.

The sign-in feature uses Supabase Auth password accounts with an internal alias derived from the display name. The anon key is public in a static site. The included room policies are intentionally permissive for a small demo and are not suitable for sensitive/private documents. Before making the site public, tighten the `rooms` policies so only authenticated room owners and members can read or update room data. Local documents still remain in that browser unless they are shared in a live room.

### Friends, party invitations, and the password vault

- Use `#friends` to search public display names, send or respond to friend requests, remove friends, and see which accepted friends are online and what game or Docs section they are using. Activity is visible only to accepted friends.
- Use the always-visible **Request to join** and **Invite to party** buttons beside each friend. If a friend has no party, accepting a request creates a party lobby for you to join from Party activity. If you have no party when inviting, Docs creates a lobby first. Party invitations and requests have a shared 10-second cooldown enforced across tabs and devices.
- Friend, presence, and party-request records are restricted to their participants and are written through authenticated Supabase functions. The signed-in profile avatar opens `#profile`; use `#settings` to customize the browser tab appearance and moving page grid, manage local game favorites/recent history, and review account and privacy settings.
- Use `#passwords` for an optional local vault. Choose a separate vault access code (at least 8 characters); entries are encrypted in the browser with PBKDF2-derived AES-GCM keys and stored only in this browser. The access code is never stored, and the vault does not sync. After a successful sign-in, the Docs account password is held in memory for up to five minutes until the vault is unlocked, then saved encrypted in its preset entry. Losing the access code means the entries cannot be recovered.
- Use the latest [`supabase.sql`](supabase.sql) in your Supabase SQL editor for these features. Friends, online presence, and party requests do not work until the schema is applied and the user is signed in. The vault requires a modern browser with Web Crypto, served from HTTPS or localhost.

## Games and Party Mode

Open the Games tab with `#games` or **Tools → Games**. Add games in `games/<id>/` and register their IDs in [`games/games.json`](games/games.json): solo games go in `games`, and only multiplayer games that implement the Party Mode API go in `partyGames`. You do not need to edit `app.js` or mark solo games individually. See [`games/README.md`](games/README.md) for details.

To play together:

1. Share the document and invite another person.
2. Open a Party Mode game and select **Play together**. Only the document owner can start the party.
3. The other player opens the same game and selects **Join party**.
4. Everyone marks themselves ready, then the owner selects **Start game**.
5. Moves, scores, and the leaderboard sync through the shared room. The owner can end the party at any time.

Single-player games do not show a party button.

See [`games/README.md`](games/README.md) for the game folder format.

## Data and privacy

- Documents are stored in this browser with `localStorage`. Nothing is uploaded unless you create a live room and configure a backend, or join a room.
- Clearing browser data, using private browsing, or switching browsers will remove access to local documents.
- Legacy `#share=` links contain the complete document in the URL fragment. Anyone with the link can open a copy, so do not share links to private content.
- Live rooms store the shared document and participant names in the configured backend. Close the room when you are done.
- Download a copy of important documents before clearing browser storage.

## Structure

```
paper-docs/
├─ index.html      App shell, menus, toolbar, and dialogs
├─ styles.css      Layout, editor, games, print, and responsive styles
├─ app.js          Editor, storage, comments, versions, rooms, and games
├─ collab.js       Room, presence, permissions, and party transport
├─ friends.js      Friend relationships and direct party invitations
├─ app-pages.js    Profile, Settings, and workspace appearance controls
├─ password-vault.js  Locally encrypted password vault
├─ config.js       Backend URL/key and collaboration timing
├─ supabase.sql    Rooms table and demo policies
├─ games/          Games, shared party bridge, and per-game config
├─ favicon.svg     App icon
├─ assets/         Vendored Material Symbols and Roboto fonts with licenses
└─ .nojekyll       GitHub Pages support
```

## Commands

Type a command in the document and press **Enter**.

| Command | Action |
| --- | --- |
| `#help` | Show the command list |
| `#games` | Open the Games tab without closing the document |
| `#friends` | Open friend requests and party invitations |
| `#profile` | Open your profile page |
| `#settings` | Open workspace appearance and game-library settings |
| `#passwords` | Open your locally encrypted password vault |
| `#share` | Create or manage a live room |
| `#join ABC123` | Join a shared room |
| `#leave` | Leave the current room |

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Save now | `Ctrl+S` |
| Open document | `Ctrl+O` |
| New document | `Ctrl+Shift+N` (or `Ctrl+Alt+N`) |
| Print | `Ctrl+P` |
| Find and replace | `Ctrl+H` |
| Word count | `Ctrl+Shift+C` |
| Bold / italic / underline | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` |
| Insert link | `Ctrl+K` |
| Add comment | `Ctrl+Alt+M` |
| Select all | `Ctrl+A` |
| Insert page break | `Ctrl+Enter` |
| Keyboard shortcuts | `Ctrl+/` |

Some browsers reserve `Ctrl+Shift+N` for a browser window; use `Ctrl+Alt+N` if the new-document shortcut is intercepted.

## Font licenses

The Material Symbols Outlined font is licensed under the Apache License 2.0. See `assets/MATERIAL-SYMBOLS-LICENSE.txt`.

The Roboto font is licensed under the Apache License 2.0. See `assets/ROBOTO-LICENSE.txt`.
=======
# Docs

A standalone, local-first document editor with a familiar Docs-style layout. New documents start blank as “Untitled document.” It is built with plain HTML, CSS, and JavaScript, so it runs as a static site with no build step, server, or dependencies.

> Docs is an independent project. It is not affiliated with or endorsed by Google.

## Features

- Rich-text editing with headings, lists, checklists, alignment, indentation, links, tables, images, and page breaks
- Font family, 1-96 pt font sizes, text color, highlight color, line spacing, and paragraph spacing
- Document tabs with add, rename, duplicate, delete, and per-tab content and comments
- Document outline generated from the active tab's headings
- Find and replace with match highlighting
- Comments anchored to selected text
- Autosave to browser local storage, plus version history (up to 12 recent versions)
- Multiple local documents with search, open, copy, rename, move, and delete
- Docs home with recent documents and one-click blank-document creation
- Page setup for Letter, A4, Legal, and Tabloid, portrait or landscape, margins, and page color
- Zoom controls, print layout toggle, ruler with draggable margins, and full screen
- Live shared rooms with room codes, an invite link, Editor/Viewer roles, participant presence, and owner controls
- Typing, formatting, tabs, and titles sync live; Viewers get a read-only document
- Party Mode for supported games: lobby, ready-up, synchronized play, scores, and leaderboard
- Recently played games, per-game favorites that can be toggled from game cards or the player, and a favorites filter
- Commands typed in the document (`#help`, `#games`, `#share`, `#join CODE`, `#leave`)
- Downloads as HTML, plain text, or Word-compatible `.doc`, plus legacy self-contained share links
- Import `.html` and `.txt` files, paste or drop images, and print documents

## Run locally

Because the site is fully static, you can open `index.html` directly. For the best results (and to match GitHub Pages), serve the folder over HTTP:

```powershell
# Any static server works. For example, with Python:
python -m http.server 8080
```

Then visit <http://localhost:8080>.

## Publish with Here.now

Run `.\linkgen.ps1` from the project folder in PowerShell to publish the current site or update its existing Here.now URL. The script publishes the app, game files, and assets; it does not publish `.git`, `README.md`, or `supabase.sql`. It reads the API key from `%USERPROFILE%\.herenow\credentials`, keeps deployment state under `%USERPROFILE%\.herenow\sites`, and never puts the API key in the website.

Use `.\linkgen.ps1 -DryRun` to inspect the files and sizes without publishing. Despite its filename, this script is only a deployment helper; the in-app Link Generator has been removed.

## Publish with GitHub Pages

1. Create a new GitHub repository (for example, `paper-docs`).
2. Upload the **contents of this folder** to the repository root. The repository root should contain `index.html`, `styles.css`, `app.js`, `favicon.svg`, `assets/`, and this README.
3. In the repository, open **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Select the `main` branch and the `/ (root)` folder, then save.
6. GitHub will publish the site at `https://<your-username>.github.io/<repository>/` after a short delay.

The included `.nojekyll` file tells GitHub Pages to serve the files as-is. All asset paths are relative, so the site works from a repository subpath.

## Sharing and live rooms

Open **Share**, choose the access new people get, and select **Create room**. You get a short room code and an invite link.

- **Editor** can change the document, tabs, and title.
- **Viewer** can read and scroll but cannot edit.
- The owner can change the default access, change each person's role, remove people, or close the room.
- Anyone can join with the room code, the invite link, or by typing `#join CODE` in the document.
- `#leave` returns to your own copy and stops live sync.

Without configuration, rooms use `localStorage` plus `BroadcastChannel`. That demo mode syncs **between tabs and windows in the same browser** and is useful for testing.

### Accounts and cross-device rooms/parties with Supabase

The account button in the top-right opens display-name/password sign-in and account creation. The same Supabase project powers accounts, profiles, and live room/party synchronization. Supabase Auth requires email internally, so the app maps each unique display name to a private, deterministic alias; users never need to enter or confirm an email address.

1. Create a free project at <https://supabase.com>.
2. Open the **SQL editor** and run [`supabase.sql`](supabase.sql). This creates the `rooms`, `profiles`, friends, and party-invitation tables, policies, functions, and the grants the API needs. If you ran an older copy, run the latest file again — the grants are what fix `permission denied for table rooms (42501)`.
3. In **Authentication → Providers**, make sure Email is enabled and turn off **Confirm email**. The app uses internal email aliases that cannot receive confirmation messages, so confirmation must be disabled.
4. In **Project settings → API**, copy the **Project URL** (for example `https://your-project.supabase.co`, with no `/rest/v1/` suffix) and the **anon public** or **publishable** key.
5. Paste them into `config.js`:

```js
window.PAPERDOCS_CONFIG = {
  supabaseUrl: "https://your-project.supabase.co",
  supabaseAnonKey: "your-anon-public-key",
  pollMs: 1400,
  heartbeatMs: 9000,
  appName: "Docs",
  supportEmail: ""
};
```

The room row stores the shared document, member presence, roles, and party state as JSON. This is what lets people join the same party from different devices. Writes use an optimistic `revision` check so two editors do not silently overwrite each other; on a conflict the client retries with the latest row.

Create an account or sign in with a display name and password. Names are unique across devices, case-insensitively, through both Supabase Auth's alias uniqueness and the `profiles` table. A profile picture is optional and can be changed later. Until `supabase.sql` has been run, profiles are saved on that device.

The sign-in feature uses Supabase Auth password accounts with an internal alias derived from the display name. The anon key is public in a static site. The included room policies are intentionally permissive for a small demo and are not suitable for sensitive/private documents. Before making the site public, tighten the `rooms` policies so only authenticated room owners and members can read or update room data. Local documents still remain in that browser unless they are shared in a live room.

### Friends, party invitations, and the password vault

- Use `#friends` to search public display names, send or respond to friend requests, remove friends, and see which accepted friends are online and what game or Docs section they are using. Activity is visible only to accepted friends.
- Use the always-visible **Request to join** and **Invite to party** buttons beside each friend. If a friend has no party, accepting a request creates a party lobby for you to join from Party activity. If you have no party when inviting, Docs creates a lobby first. Party invitations and requests have a shared 10-second cooldown enforced across tabs and devices.
- Friend, presence, and party-request records are restricted to their participants and are written through authenticated Supabase functions. The signed-in profile avatar opens `#profile`; use `#settings` to customize the browser tab appearance and moving page grid, manage local game favorites/recent history, and review account and privacy settings.
- Use `#passwords` for an optional local vault. Choose a separate vault access code (at least 8 characters); entries are encrypted in the browser with PBKDF2-derived AES-GCM keys and stored only in this browser. The access code is never stored, and the vault does not sync. After a successful sign-in, the Docs account password is held in memory for up to five minutes until the vault is unlocked, then saved encrypted in its preset entry. Losing the access code means the entries cannot be recovered.
- Use the latest [`supabase.sql`](supabase.sql) in your Supabase SQL editor for these features. Friends, online presence, and party requests do not work until the schema is applied and the user is signed in. The vault requires a modern browser with Web Crypto, served from HTTPS or localhost.

## Games and Party Mode

Open the Games tab with `#games` or **Tools → Games**. Add games in `games/<id>/` and register their IDs in [`games/games.json`](games/games.json): solo games go in `games`, and only multiplayer games that implement the Party Mode API go in `partyGames`. You do not need to edit `app.js` or mark solo games individually. See [`games/README.md`](games/README.md) for details.

To play together:

1. Share the document and invite another person.
2. Open a Party Mode game and select **Play together**. Only the document owner can start the party.
3. The other player opens the same game and selects **Join party**.
4. Everyone marks themselves ready, then the owner selects **Start game**.
5. Moves, scores, and the leaderboard sync through the shared room. The owner can end the party at any time.

Single-player games do not show a party button.

See [`games/README.md`](games/README.md) for the game folder format.

## Data and privacy

- Documents are stored in this browser with `localStorage`. Nothing is uploaded unless you create a live room and configure a backend, or join a room.
- Clearing browser data, using private browsing, or switching browsers will remove access to local documents.
- Legacy `#share=` links contain the complete document in the URL fragment. Anyone with the link can open a copy, so do not share links to private content.
- Live rooms store the shared document and participant names in the configured backend. Close the room when you are done.
- Download a copy of important documents before clearing browser storage.

## Structure

```
paper-docs/
├─ index.html      App shell, menus, toolbar, and dialogs
├─ styles.css      Layout, editor, games, print, and responsive styles
├─ app.js          Editor, storage, comments, versions, rooms, and games
├─ collab.js       Room, presence, permissions, and party transport
├─ friends.js      Friend relationships and direct party invitations
├─ app-pages.js    Profile, Settings, and workspace appearance controls
├─ password-vault.js  Locally encrypted password vault
├─ config.js       Backend URL/key and collaboration timing
├─ supabase.sql    Rooms table and demo policies
├─ games/          Games, shared party bridge, and per-game config
├─ favicon.svg     App icon
├─ assets/         Vendored Material Symbols and Roboto fonts with licenses
└─ .nojekyll       GitHub Pages support
```

## Commands

Type a command in the document and press **Enter**.

| Command | Action |
| --- | --- |
| `#help` | Show the command list |
| `#games` | Open the Games tab without closing the document |
| `#friends` | Open friend requests and party invitations |
| `#profile` | Open your profile page |
| `#settings` | Open workspace appearance and game-library settings |
| `#passwords` | Open your locally encrypted password vault |
| `#share` | Create or manage a live room |
| `#join ABC123` | Join a shared room |
| `#leave` | Leave the current room |

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Save now | `Ctrl+S` |
| Open document | `Ctrl+O` |
| New document | `Ctrl+Shift+N` (or `Ctrl+Alt+N`) |
| Print | `Ctrl+P` |
| Find and replace | `Ctrl+H` |
| Word count | `Ctrl+Shift+C` |
| Bold / italic / underline | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` |
| Insert link | `Ctrl+K` |
| Add comment | `Ctrl+Alt+M` |
| Select all | `Ctrl+A` |
| Insert page break | `Ctrl+Enter` |
| Keyboard shortcuts | `Ctrl+/` |

Some browsers reserve `Ctrl+Shift+N` for a browser window; use `Ctrl+Alt+N` if the new-document shortcut is intercepted.

## Font licenses

The Material Symbols Outlined font is licensed under the Apache License 2.0. See `assets/MATERIAL-SYMBOLS-LICENSE.txt`.

The Roboto font is licensed under the Apache License 2.0. See `assets/ROBOTO-LICENSE.txt`.
>>>>>>> ca57b9e3a1d65f787735b211f47cb8e324597d31
