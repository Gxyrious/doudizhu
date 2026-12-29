# Dou Dizhu

[简体中文](README.md)

Play three-player Dou Dizhu in your browser. Invite friends with a six-digit room code, link or QR code. Choose **Quick play** to practice against two bots.

![The orange avatar marks the landlord. Each seat shows the player's running score.](screenshots/en/table.png)

## Select cards and review plays

Click individual cards or drag across a group. Drag over **33 4 5 6 77** and release to select **3 4 5 6 7**. When following, the game looks for a play that beats the previous one. **Hint** cycles through alternatives. Double-click an empty spot to clear your selection.

Hold **H** or **History** to see the landlord’s plays in the first row, followed by the next and previous players. Release to bring back the bottom cards, base score, multiplier and counter.

![The three players’ cards and passes in playing order](screenshots/en/history.png)

## Private rooms

- Choose **1–99 rounds** and **5–20 seconds per turn**. A random player opens the first round. The player after the previous landlord opens each subsequent round.
- Pass or bid **1, 2 or 3**. Each bid must beat the current high bid. A bid of 3 wins immediately. The winning bid sets the base score.
- Optionally enable the card counter and require a bid with both jokers or all four 2s. Doubling can be optional or required. The third option requires doubling and limits bids to 3. You may still pass unless your hand requires a bid.
- Each new round starts automatically after a six-second score break. The match ends with final standings. A vote by at least half of the human players can end it early. Completed rounds stay in your account history.
- Reclaim an offline seat with the same account and room code. Each player can choose English, 简体中文, 繁體中文 or 日本語 independently.

| Create a room | Round results |
| :---: | :---: |
| ![Choose rounds, turn timer, bidding and doubling](screenshots/en/room.png) | ![Check scores, the countdown and who bids first](screenshots/en/result.png) |

## Run locally

```sh
docker compose up -d --build --wait
```

Open [the game](http://localhost:3088/). Friends on the same network can use the host’s LAN IP address and port `3088`.
