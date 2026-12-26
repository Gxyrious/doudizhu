# Dou Dizhu

[简体中文](README.md)

Play three-player Dou Dizhu in your browser. Invite friends with a six-digit room code, link or QR code. Choose **Quick play** to practice against two bots.

![The landlord leads a pair of threes, Iris plays sevens and Leo selects nines](screenshots/en/table.png)

## Follow the plays

Click or drag to select cards. **Hint** cycles through legal plays. Hold **H** or **History** to see the landlord’s plays in the first row, followed by the next and previous players. Release to bring back the bottom cards, multiplier and card counter.

![The first column shows the opening pairs of threes, sevens and nines](screenshots/en/history.png)

## Private rooms

- Choose **1–99 rounds** and **5–20 seconds per turn**. Set optional or required doubling, enable the counter, or require a bid with both jokers or all four twos.
- Reconnect after a dropped connection. A room ends early if at least half of the human players vote to close it. Completed rounds stay in your account history.
- Each player can choose English, 简体中文, 繁體中文 or 日本語 independently.

| Create a room | Round results |
| :---: | :---: |
| ![Choose rounds, turn timer, doubling and other rules](screenshots/en/room.png) | ![Compare doubling, round scores and totals](screenshots/en/result.png) |

## Run locally

```sh
docker compose up -d --build --wait
```

Open [the game](http://localhost:3088/). Friends on the same network can use the host’s LAN IP address and port `3088`.
