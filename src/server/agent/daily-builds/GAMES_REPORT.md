# GoodBuild daily games

The catalog contains 13 new games and the day 4 pilot. All score locally without connecting a wallet and use the game kit’s leaderboard when players choose to post. Each new game has three edit slots. The name and theme slots edit only `src/play/identity.ts`, and the accent slot edits only `--signal` in `src/styles.css`.

## Games and slots

| Day | Game | Slots and defaults | Progression |
| --- | --- | --- | --- |
| 2 | Tray Catch | Game name · Tray Catch; Snack to catch · Puff-puff; Accent colour · `#ffd179` | Goes on until you lose (D274). Five shifts: more peppers, orders in threes, wind, power cut, hot oil. Power-ups: Big tray, Slow oil, Pepper guard. |
| 4 | After the Bell (pilot) | Game name · After the Bell; What to break · Exam papers; Accent colour · `#f6a65f` | Three paper arrangements, reinforced papers and a faster ball. The theme slot edits `src/play/desk.ts`. |
| 6 | Grotto Glide | Game name · Grotto Glide; Survey craft · Fieldwork drone; Accent colour · `#71ead4` | The tunnel speeds up and gate openings narrow. |
| 8 | Four by the Veranda | Game name · Four by the Veranda; Opponent name · Veranda rival; Accent colour · `#ffd75b` | The computer searches three, four and five plies over the three-board set. |
| 10 | Match the Stamp | Game name · Match the Stamp; Collection name · Faculty loans; Accent colour · `#f6ba85` | Move from four to six to eight pairs. First reveals and matches score separately. |
| 12 | Shuttle Weave | Game name · Shuttle Weave; Shuttle fleet · Gate shuttle; Accent colour · `#fcb750` | Goes on until you lose (D274). Five roads: heavy traffic, market, bridge, night rain, police stop. Power-ups: Shield, Fare magnet, Turbo. There is always a way through. |
| 14 | Grow the Garden Snake | Game name · Grow the Garden Snake; Fruit to collect · Garden berries; Accent colour · `#bbdf65` | Goes on until you lose (D274). Five seasons: hedges, mushrooms, dust, beetles, fences. Power-ups: Shears, Ghost body, Double fruit. |
| 16 | Rooftop Hop | Game name · Rooftop Hop; Climber name · Campus courier; Accent colour · `#ffe38d` | The flood speeds up and newly generated roofs get narrower. |
| 18 | Crate Stack | Game name · Crate Stack; Stack material · Produce crates; Accent colour · `#ffad94` | The hoist speeds up. Partial overlaps narrow the next crate. |
| 20 | Call the Card | Game name · Call the Card; Deck name · Common room deck; Accent colour · `#f5d776` | Points rise in later phases. After card eight, a wrong call costs two lives. Ties are pushes. |
| 22 | Find the Gate | Game name · Find the Gate; Destination · East gate; Accent colour · `#a8e2d3` | Three generated maze sizes with a step budget and points for discovering new paths. |
| 24 | Unscramble the Notes | Game name · Unscramble the Notes; Study group · Tutorial circle; Accent colour · `#fbc2c1` | Six words of increasing length with clues, partial credit and a reveal action. |
| 26 | Beat the Pop Quiz | Game name · Beat the Pop Quiz; Quiz desk name · Campus radio; Accent colour · `#ffc68b` | Nine questions across three topics. Later questions carry more points and add a fourth option. |
| 28 | Checkmate at the Quad | Game name · Checkmate at the Quad; Chess rival · Quad regular; Accent colour · `#efcd83` | Full standard-board move generation and a two-ply computer search that increases to three plies. |

## Quiz sources

Each explanation links directly to the source used to check its answer.

- GoodDollar token and UBI terminology. [GoodDollar developer documentation](https://docs.gooddollar.org/for-developers/developer-guides/how-to-integrate-the-gusd-token)
- GoodWallet and GoodDapp claiming. [GoodDollar claiming guide](https://docs.gooddollar.org/user-guides/frequently-asked-questions/using-gooddollar)
- Celo’s Ethereum Layer 2 and native token. [Celo documentation](https://docs.celo.org/learn/index)
- Celo’s 2025 migration year and date. [Celo Core Co. migration recap](https://celo.org/blog/celo-s-first-year-as-an-l2-scaling-the-programmable-rails-for-global-finance)
- Campus library names and the location of Akoka. [University of Ibadan library guide](https://library.ui.edu.ng/library-guide), [Obafemi Awolowo University library](https://holibrary.oauife.edu.ng/), [University of Lagos campus guide](https://unilag.edu.ng/campus/)
