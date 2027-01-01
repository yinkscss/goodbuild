import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PrizeClaimCard, type PrizeView } from "./prize-claim-card";

vi.mock("@/lib/auth/context",()=>({useAuth:()=>({ready:true,user:{id:"fixture"}})}));
afterEach(()=>vi.unstubAllGlobals());
const award:PrizeView={rank:11,title:"Example winner",alias:"Builder",approvals:23,rankGd:16100,approvalGd:7521,totalGd:23621,wallet:"0x000000000000000000000000000000000000000b",status:"available",requestedAt:null,paidAt:null,txHash:null};

it("shows a retry after a server failure, then loads the winning award",async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({message:"internal failure"}),{status:500})).mockResolvedValueOnce(new Response(JSON.stringify(award)));
  vi.stubGlobal("fetch",fetcher);render(<PrizeClaimCard/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not check for your hackathon prize");
  expect(screen.queryByRole("button",{name:"Claim prize"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Retry prize check"}));
  expect(await screen.findByRole("heading",{name:"Example winner"})).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Claim prize"})).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("shows a retry after network failure, and hides the card on a successful null response",async()=>{
  const fetcher=vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(new Response("null"));
  vi.stubGlobal("fetch",fetcher);render(<PrizeClaimCard/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not check for your hackathon prize");
  fireEvent.click(screen.getByRole("button",{name:"Retry prize check"}));
  await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(2));
  await waitFor(()=>expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(screen.queryByRole("button",{name:"Claim prize"})).not.toBeInTheDocument();
});

it("keeps the account-review message visible for forbidden claims",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({message:"Your registered wallet needs review."}),{status:403})));
  render(<PrizeClaimCard/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Your registered wallet needs review.");
  expect(screen.getByRole("button",{name:"Retry prize check"})).toBeInTheDocument();
});

it("does not show error or claim action for a successful ineligible response",async()=>{
  const fetcher=vi.fn(async()=>new Response("null"));
  vi.stubGlobal("fetch",fetcher);render(<PrizeClaimCard/>);
  await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Retry prize check"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Claim prize"})).not.toBeInTheDocument();
});
