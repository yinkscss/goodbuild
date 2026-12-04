"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth/context";
import { NAME_MAX, avatarIdOf, nameProblem, tidyName } from "@/lib/profile";
import { cn } from "@/lib/utils";
import { AvatarPicker } from "./avatar-picker";
import { SavedToast, useProfileSave } from "./use-profile-save";

const INPUT = "w-full min-w-0 rounded-[14px] bg-surface px-3.5 py-3 text-[15px] text-ink shadow-card outline-none focus-visible:shadow-focus";

/** The name box. Plain-word problems show under it; Enter submits. */
export function NameField({
  value,
  onChange,
  onSubmit,
  problem,
  label = "Your name",
  autoFocus,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  problem?: string | null;
  label?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const id = React.useId();
  return (
    <div className={cn("text-left", className)}>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-grey-600">
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onSubmit?.();
          }
        }}
        maxLength={NAME_MAX}
        autoFocus={autoFocus}
        autoComplete="nickname"
        enterKeyHint="done"
        aria-invalid={Boolean(problem)}
        aria-describedby={problem ? `${id}-problem` : undefined}
        className={INPUT}
      />
      {problem && (
        <p id={`${id}-problem`} role="alert" className="mt-1.5 flex items-start gap-2 text-[13px] text-danger">
          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-danger" aria-hidden />
          {problem}
        </p>
      )}
    </div>
  );
}

/** Edit profile as a dialog: picture and name together (the desktop account menu, D204). */
export function ProfileEditorDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const profile = useProfileSave();
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-[440px] sm:max-w-[440px] [&_input]:bg-canvas [&_input]:shadow-none">
          <EditorForm profile={profile} onClose={() => onOpenChange(false)} />
        </DialogContent>
      </Dialog>
      <SavedToast show={profile.saved} />
    </>
  );
}

/** Mounted only while the dialog is open, so it always starts from what is saved. */
function EditorForm({ profile, onClose }: { profile: ReturnType<typeof useProfileSave>; onClose: () => void }) {
  const auth = useAuth();
  const { save, saving, error } = profile;
  const [name, setName] = React.useState(auth.user?.displayName ?? "");
  const [avatar, setAvatar] = React.useState(() => avatarIdOf(auth.user));
  const [touched, setTouched] = React.useState(false);
  const problem = touched ? nameProblem(name) : null;
  const submit = async () => {
    setTouched(true);
    if (nameProblem(name)) return;
    if (await save({ displayName: tidyName(name), avatar })) onClose();
  };
  return (
    <>
      <DialogTitle className="text-lg font-semibold">Edit profile</DialogTitle>
      <DialogDescription className="mt-1 text-sm text-grey-600">Pick a picture and a name. Only you and the people you share with see it.</DialogDescription>
      <AvatarPicker value={avatar} onChange={setAvatar} className="mt-5" />
      <NameField value={name} onChange={setName} onSubmit={() => void submit()} problem={problem} className="mt-5" />
      {error && (
        <p role="alert" className="mt-3 text-[13px] text-danger">
          {error}
        </p>
      )}
      <div className="mt-6 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" onClick={() => void submit()} disabled={saving}>
          {saving && <Loader2 className="animate-spin" aria-hidden />} Save
        </Button>
      </div>
    </>
  );
}
