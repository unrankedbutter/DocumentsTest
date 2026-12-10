# DocumentsTest Update Summary

## Changes implemented

### 1. Chess game (major upgrade)
- Professional dark Chess.com-inspired interface
- Detailed piece graphics (Lichess cburnett SVG set)
- **Smooth piece movement animations** between squares (pieces translate; no full-board re-render pop)
- Capture, castling, en passant, and promotion visual handling
- Selection uses subtle square highlights only — **no bounce/pop on every piece when selecting**
- Synthesized sound effects: move, capture, check, castle, promote, checkmate, game end
- Mute/unmute control
- Move history, captured pieces, resign, undo (local), flip board
- Same-device pass-and-play and party/online sync via existing DocsParty bridge
- Full chess rules via chess.js (legal moves, check/checkmate, stalemate, castling, en passant, promotion, draws)
- Custom game icon from supplied green pawn on solid black background (`games/chess/icon.png`)

### 2. Party game interface
- Removed the party-game info popup (`showPartyGameInfo`) so games open directly from the library
- Party games keep the PARTY tag; no lock overlays required to play

### 3. Party system
- **Play Together / Start game** still launches the game for all party members via existing `handlePartyUpdate` auto-open
- Party end now closes the game player and clears the party bar for all clients when party becomes null
- Party settings (page lock, member invites, join approval, end party) are exposed inside the **Share** dialog when a party is active
- Existing dedicated party settings dialog retained for max-player controls

### 4. Profile + Friends
- Removed separate Friends utility page from navigation (`UTILITY_PAGES`)
- `#friends` and `#profile` both open **Profile & Friends**
- Friends UI is mounted under the Profile view (`#profileFriendsMount`)
- Existing friend relationships, requests, and Supabase RPCs preserved

### 5. Profile pictures
- Existing avatar system (data-URL photos + presets) continues to drive friends lists and profiles
- Fallback initials when no picture is set

### 6. Here.now / Link Generator removal
- Deleted `linkgen-portal/`, `.herenow/`, and `linkgen.ps1`
- Removed Here.now section from README
- No remaining functional references in app code

### 7. General
- Cache-busting query strings updated on main assets
- Share dialog party card styling added

## Manual steps
- None required for chess, party UI, or profile merge
- If you have not already, ensure `supabase.sql` has been applied for friends/party RPCs (unchanged schema expectations)

## Testing notes
**Tested / verified in code:**
- Chess module structure, animation approach, sound hooks, icon generation
- Balanced braces in app.js after patches
- Here.now folders removed
- Friends tab removed from utility pages; profile mounts friends
- Party end cleanup path in handlePartyUpdate
- Share dialog includes party settings section

**Could not fully verify in this environment (no live multi-browser / Supabase session):**
- Live party move synchronization between two real clients
- Host selecting subset of players when room exceeds game maxPlayers (host still uses party join flow; maxPlayers is enforced by existing collab party logic)
- Visual smoothness of chess animations in every browser
- Audio autoplay policies on all mobile browsers (first user gesture unlocks AudioContext)
- GitHub Pages deploy (static structure unchanged; should deploy as before)

## Files touched
- `games/chess/*` (full rewrite + new icon)
- `app.js` (party dialog removal, profile/friends merge, party end cleanup, share party settings)
- `app-pages.js`, `friends.js`, `styles.css`, `index.html`, `README.md`
- Removed: `linkgen-portal/`, `.herenow/`, `linkgen.ps1`
