"use client";

import { Composer } from "@/components/workspace/chat-panel";

export function ComposerPreview({ advanced }: { advanced: boolean }) {
  return <main className="flex min-h-dvh items-end justify-center bg-canvas p-2 sm:p-6">
    <section className="w-full max-w-lg rounded-block bg-surface pt-5 shadow-card">
      <div className="px-5 pb-5 text-sm text-ink">What would you like to change in your app?</div>
      <Composer assets={[]} assetUrls={{}} onUpload={async () => {}} onRemove={async () => {}} onChangeKind={async () => {}} uploading={false} running={false} estimate={{ buildMicro: 70_000, planMicro: 0 }} availableMicro={1_000_000} onSend={() => {}} onThink={() => {}} placeholder="Ask for a change…" advancedAvailable={advanced} />
    </section>
  </main>;
}
