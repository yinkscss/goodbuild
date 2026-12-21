import { campusApp } from "./app-shell";
import { entries, idField, sol, titleField } from "./app-contracts";

export const communityVote = campusApp({
  day: 27, id: "community-vote", name: "Student Assembly",
  heading: "Put it to the floor.", context: "Students’ Union · Campus proposals",
  tagline: "Propose something the union could do, then let campus wallets vote for, against, or abstain.",
  note: "Proposals are advisory and expire after three days. Each wallet gets one public vote per proposal. The union follows up on the outcome off-chain.",
  ledger: "Motions on the floor", empty: "There are no motions yet. Put your first idea on the floor.",
  actionTitle: "Assembly desk", metricLabels: ["Motions", "Latest for", "Latest against"], rowUnit: "count",
  states: ["Open", "Closed"], mark: "◉", theme: ["#592e81", "#f5eff8", "#e9def6", "'Arial Black', 'Arial', sans-serif"],
  skin: `
.intro { border-radius: 100px 100px 12px 12px; text-align: center; padding: 35px 16px 18px; }
.intro h1 { max-width: none; text-transform: uppercase; font-size: clamp(2rem, 8vw, 5rem); }
.intro p { margin-inline: auto; }
.sigil { width: 210px; height: 210px; inset: auto 0 -80px; margin: auto; border-radius: 50%; border: 5px double currentColor; }
.metrics { border-radius: 12px 12px 34px 34px; }
.ledger li { border-top: 0; border-bottom: 2px dotted var(--rule); }
.ledger li::before { content: "•"; color: var(--accent); }
.ledger li > div { margin-inline-end: auto; }
@media (max-width: 729px) { .stage { grid-template-areas: "intro" "ledger" "metrics" "work" "note"; } }
@media (min-width: 730px) {
  .stage { grid-template-columns: .85fr 1.3fr .85fr; grid-template-areas: "intro intro intro" "work ledger metrics" "note note note"; }
  .intro { padding-top: 44px; min-height: 227px; }
}
`,
  contract: "poll", contractName: "StudentAssembly", manifest: [{ name: "StudentAssembly", args: {} }],
  solidity: sol + `
import {GoodPoll} from "./goodbuild/GoodPoll.sol";

error InvalidMotionText();

contract StudentAssembly is GoodPoll {
${entries}
    mapping(uint256 => address) public author;
    constructor() GoodPoll(false, address(this)) {}

    function putMotion(string calldata question) external {
        if (bytes(question).length > 96) revert InvalidMotionText();
        uint256 id = this.createPoll(question, 3, uint64(block.timestamp + 3 days));
        author[id] = _msgSender();
    }

    function dashboard(address) external view returns (uint256[4] memory m, Entry[] memory rows) {
        uint256 size = pollCount < 8 ? pollCount : 8;
        rows = new Entry[](size);
        m[0] = pollCount;
        for (uint256 i; i < size; ++i) {
            uint256 id = pollCount - i;
            Poll memory motion = this.getPoll(id);
            uint256[] memory votes = this.results(id);
            uint8 status = block.timestamp < motion.endsAt ? 0 : 1;
            rows[i] = Entry(id, motion.question, author[id], votes[0] + votes[1] + votes[2], status);
            if (i == 0) {
                m[1] = votes[0];
                m[2] = votes[1];
                m[3] = votes[2];
            }
        }
    }
}
`,
  actions: `  const result: Action[] = [{ button: "Put forward a motion", done: "Motion opened", method: "putMotion",
    fields: [${titleField}], args: (v) => [text(v.title)] }];
  if (data.rows.some((row) => row.state === 0)) result.push(
    ...["for", "against", "abstain"].map((label, choice) => ({ button: "Vote " + label, done: "Assembly vote recorded", method: "vote",
      fields: [${idField}] as Field[], args: (v: Record<string, string>) => [integer(v.id), choice] })));
  return result;`,
  main: { action: "Put forward a motion", done: "Motion opened", fields: [["Title", "Open the library until 9 pm in exam week"]] },
});
