"use client";

import * as React from "react";

/**
 * Where each app's check-in on Celo is, for as long as the page is open (D266). The card and the screen after a build share
 * it: neither asks for a second check-in while the wallet has the first, and a server answer that left before the check-in
 * arrived can't bring the button back. A check-in that didn't go through is forgotten, so it can be tried again.
 */
export type CheckInState = "waiting" | "made";

const states = new Map<string, CheckInState>();
const listeners = new Set<() => void>();

export const checkInState = (projectId: string): CheckInState | undefined => states.get(projectId);

export function setCheckIn(projectId: string, state: CheckInState | undefined) {
  if (state) states.set(projectId, state);
  else states.delete(projectId);
  for (const tell of listeners) tell();
}

/** For tests: a new page. */
export function forgetCheckIns() {
  states.clear();
  for (const tell of listeners) tell();
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

export function useCheckIn(projectId: string | undefined): CheckInState | undefined {
  return React.useSyncExternalStore(subscribe, () => (projectId ? states.get(projectId) : undefined), () => undefined);
}
