import type { CreditsHeld } from "@/server/credits/holds";

/** "A", "A and B", or "A and 2 more". */
function names(projects: string[]) {
  if (projects.length <= 2) return projects.join(" and ");
  return `${projects[0]} and ${projects.length - 1} more`;
}

/**
 * D269: the person has credits, but builds in their apps have them set aside. Before this they saw "Out of credits"
 * and a button to buy more. DESIGN_SYSTEM §4 card, warning dot, no button: it clears by itself.
 */
export function CreditsHeldCard({ held, prompt }: { held: CreditsHeld | null; prompt: string | null }) {
  const where = held?.projects.length ? names(held.projects) : "another build";
  return (
    <div className="rounded-block bg-canvas p-4" role="status">
      <div className="flex items-start gap-3">
        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-medium">Your credits are safe</p>
          <p className="text-sm break-words text-grey-600">
            {held?.paused ? `Building is paused on our side for now. Your credits are saved for ${where}, which starts on its own.` : `They're being used for ${where} right now.`}{" "}
            {prompt ? "Keep this page open and your message sends by itself after that. No need to add more." : "Try again after that. No need to add more."}
          </p>
          {prompt && <p className="mt-2 line-clamp-2 text-sm break-words text-grey-600">&ldquo;{prompt}&rdquo;</p>}
        </div>
      </div>
    </div>
  );
}
