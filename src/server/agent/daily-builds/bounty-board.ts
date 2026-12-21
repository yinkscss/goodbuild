import { campusApp } from "./app-shell";
import { amountField, entries, gd, idField, personField, pool, publisher, sol, titleField } from "./app-contracts";

export const bountyBoard = campusApp({
  day: 13, id: "bounty-board", name: "Department Task Board",
  heading: "Small jobs. Real G$.", context: "Computer Science Association · Work board",
  tagline: "Post a task with a funded reward. Submit your work by task number and get paid when the poster approves it.",
  note: "Agree on scope before starting. The poster can cancel before paying, and decides which submission gets the reward. The poster sees the latest three submissions for each visible task. Keep links and notes public-safe.",
  ledger: "Pinned tasks", empty: "Nothing pinned yet. Start with a task someone can finish in an afternoon.",
  actionTitle: "Task desk", metricLabels: ["Open jobs", "Rewards paid"], units: ["count", "gd"],
  rowUnit: "gd", states: ["Open", "Paid", "Cancelled", "Submission"], mark: "⌖",
  theme: ["#85372c", "#f6eee9", "#f9e2d8", "'Trebuchet MS', sans-serif"],
  skin: `
.intro { padding-left: 21px; background-image: repeating-linear-gradient(0deg, transparent 0 27px, #85372c20 27px 28px); border-radius: 0; }
.intro h1 { text-wrap: balance; }
.sigil { right: 4px; bottom: -7px; }
.ledger { border-radius: 0; border-top: 6px solid var(--accent); }
.ledger li { padding-left: 12px; border-left: 3px solid var(--tint); }
.work { border-radius: 16px 16px 4px 4px; }
@media (min-width: 730px) {
  .stage { grid-template-columns: 1.3fr .9fr; grid-template-areas: "intro intro" "ledger work" "ledger metrics" "note note"; }
  .intro h1 { max-width: none; }
  .intro { min-height: 210px; }
}
`,
  contract: "savings", contractName: "DepartmentBounties", manifest: [{ name: "DepartmentBounties", args: { gd_: gd, publisher_: publisher } }],
  solidity: sol + pool + `
error InvalidTaskTitle();
error TaskUnavailable();
error InvalidDeliveryNote();
error PosterMayApproveOpenTask();
error NoSubmission();
error PosterMayCancelOpenTask();
error UnknownTask();

contract DepartmentBounties is PooledCampusApp {
${entries}
    Entry[] private jobs;
    mapping(uint256 => mapping(address => string)) public submission;
    mapping(uint256 => address[]) private applicants;
    uint256 public openJobs;
    uint256 public paidOut;
    event WorkSubmitted(uint256 indexed id, address indexed applicant, string delivery);
    event WorkPaid(uint256 indexed id, address indexed applicant);

    constructor(IERC20 gd_, address publisher_) PooledCampusApp(gd_, "Department task rewards", publisher_) {}

    function postTask(string calldata title, uint256 reward) external nonReentrant {
        if (!(bytes(title).length > 0 && bytes(title).length <= 96)) revert InvalidTaskTitle();
        _collect(_msgSender(), reward);
        jobs.push(Entry(jobs.length + 1, title, _msgSender(), reward, 0));
        ++openJobs;
    }

    function submitWork(uint256 id, string calldata delivery) external {
        Entry storage job = _job(id);
        if (!(job.person != _msgSender() && job.state == 0)) revert TaskUnavailable();
        if (!(bytes(delivery).length > 0 && bytes(delivery).length <= 96)) revert InvalidDeliveryNote();
        if (bytes(submission[id][_msgSender()]).length == 0) applicants[id].push(_msgSender());
        submission[id][_msgSender()] = delivery;
        emit WorkSubmitted(id, _msgSender(), delivery);
    }

    function approveWork(uint256 id, address applicant) external nonReentrant {
        Entry storage job = _job(id);
        if (!(job.person == _msgSender() && job.state == 0)) revert PosterMayApproveOpenTask();
        if (bytes(submission[id][applicant]).length == 0) revert NoSubmission();
        job.state = 1;
        --openJobs;
        paidOut += job.amount;
        _pay(applicant, job.amount);
        emit WorkPaid(id, applicant);
    }

    function cancelTask(uint256 id) external nonReentrant {
        Entry storage job = _job(id);
        if (!(job.person == _msgSender() && job.state == 0)) revert PosterMayCancelOpenTask();
        job.state = 2;
        --openJobs;
        _pay(_msgSender(), job.amount);
    }

    function _job(uint256 id) private view returns (Entry storage job) {
        if (!(id > 0 && id <= jobs.length)) revert UnknownTask();
        return jobs[id - 1];
    }

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        m = [openJobs, paidOut, jobs.length, 0];
        uint256 size = jobs.length < 8 ? jobs.length : 8;
        uint256 extra;
        for (uint256 i; i < size; ++i) extra += _reviewCount(jobs[jobs.length - 1 - i], user);
        rows = new Entry[](size + extra);
        uint256 at;
        for (uint256 i; i < size; ++i) {
            Entry storage job = jobs[jobs.length - 1 - i];
            rows[at++] = job;
            uint256 reviewCount = _reviewCount(job, user);
            address[] storage people = applicants[job.id];
            for (uint256 j; j < reviewCount; ++j) {
                address person = people[people.length - 1 - j];
                rows[at++] = Entry(job.id, submission[job.id][person], person, job.amount, 3);
            }
        }
    }

    function _reviewCount(Entry storage job, address user) private view returns (uint256) {
        if (job.person != user || job.state != 0) return 0;
        uint256 count = applicants[job.id].length;
        return count < 3 ? count : 3;
    }
}
`,
  actions: `  const result: Action[] = [{ button: "Post funded task", done: "Task posted", method: "postTask",
    fields: [${titleField}, ${amountField}], args: (v) => [text(v.title), amount(v.amount)], spend: (v) => amount(v.amount) }];
  if (data.metrics[0]) result.push(
    { button: "Submit work", done: "Work submitted", method: "submitWork", fields: [${idField},
      { key: "message", label: "Delivery link or note", kind: "text" }],
      args: (v) => [integer(v.id), text(v.message)] },
    { button: "Approve and pay", done: "Work approved and paid", method: "approveWork", fields: [${idField}, ${personField}],
      args: (v) => [integer(v.id), walletAddress(v.person)], detail: "Only the poster can pay. Check the work with the applicant first." },
    { button: "Cancel my task", done: "Task cancelled and refunded", method: "cancelTask", fields: [${idField}], args: (v) => [integer(v.id)] });
  return result;`,
  main: { action: "Post funded task", done: "Task posted", fields: [["Title", "Design the seminar flyer"], ["Amount (G$)", "250"]] },
});
