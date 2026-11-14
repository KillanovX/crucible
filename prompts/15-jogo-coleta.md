---
title: Jogo · Coleta em grade
category: Jogo
type: web
difficulty: média
requires: browser
---
Build a small browser puzzle game called Coleta, following this specification exactly. It will be played automatically in a headless browser with real key presses, so the DOM contract below must be followed to the letter.

DELIVERABLE
- One file named index.html in the current directory, with CSS and JavaScript inline. No external resources of any kind (no CDNs, fonts, images or libraries). It must work when opened directly from disk (file://).

LEVEL
The board has 8 rows and 8 columns. Row 0 is the top, column 0 the left. The level, row by row (P = player start, # = wall, C = coin, . = empty):
  P..#...C
  .#.#.#..
  .#.C.#.#
  C#.#.#..
  ...#.C.#
  .#.##.#.
  .#C...#C
  ...#....

DOM CONTRACT
- 64 cell elements, each with the attribute data-cell="r-c" (for example data-cell="3-0") and the attribute data-kind set to exactly one of: wall, coin, empty, player. The player's cell has data-kind="player". A collected coin's cell becomes empty.
- #score: the score as an integer. #moves: the number of moves as an integer. #coins-left: the remaining coins as an integer.
- #status: exactly "Playing" while the game is running and exactly "You win!" once every coin is collected.
- #best: the fewest moves of any finished game, or "-" if no game was ever finished.
- button#reset: restarts the level (player, coins, score, moves and status), keeping best.

RULES
- Arrow keys and W/A/S/D move the player one cell. Listen on the document; arrow keys must not scroll the page.
- A move into a wall or off the board does nothing and does not count as a move. Every successful move adds 1 to moves.
- Entering a coin cell collects it: score +10, coins-left −1.
- When the last coin is collected, status becomes "You win!" and further key presses are ignored until reset.
- best is saved in localStorage under the key "coleta.best" and shown in #best on load.

LOOK
- Board centered on the page, square cells of equal size, clearly different looks for wall, coin, empty and player, and the score, moves, coins left, best, status and reset button above the board.
- At 375 px of viewport width the whole board fits on screen without horizontal scrolling.
=== CHECKLIST ===
- Visual claro: parede, moeda, vazio e jogador fáceis de distinguir
- Feedback ao coletar moeda e ao vencer, sem atrapalhar o jogo
- Código organizado: estado separado da renderização
- Bom no celular (375 px) e no desktop
