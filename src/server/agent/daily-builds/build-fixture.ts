import { checkApp, checkContracts } from "../checks";
import { templateById, templateFiles } from "../contract-templates";
import { kitById, withKit } from "../kits/index";
import { PLATFORM_DIR, contractModule, contractsIndex, starterFiles } from "../template";

import { POLL_FACTORY, PILOT_CHAIN_ID } from "./browser-fixture";
import type { DailyBuild } from "./types";

export async function buildPilot(build: DailyBuild, deployed = false) {
  let files = starterFiles(PILOT_CHAIN_ID);
  for (const id of build.kits) files = withKit(files, kitById(id)!);
  if (build.contract) Object.assign(files, templateFiles(templateById(build.contract)!));
  Object.assign(files, build.files);

  const app = checkApp(files);
  const contracts = await checkContracts(files, { mainnet: true });
  for (const contract of contracts.contracts) {
    const addresses: Record<number, string> = {};
    if (deployed && contract.name === "ClassPoll") addresses[PILOT_CHAIN_ID] = POLL_FACTORY;
    files[PLATFORM_DIR + contract.name + ".ts"] = contractModule(contract.name, contract.abi, addresses);
  }
  if (contracts.contracts.length) files[PLATFORM_DIR + "index.ts"] = contractsIndex(contracts.contracts.map(({ name }) => name));
  return { files, app, contracts };
}
