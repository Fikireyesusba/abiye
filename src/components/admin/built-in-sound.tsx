"use client";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { playBuiltIn, type BuiltInSound } from "@/lib/app-sound/play";

/** Plays the app's built-in sound (used while no file is uploaded). */
export function BuiltInSoundButton({ sound }: { sound: BuiltInSound }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => playBuiltIn(sound)} data-testid={`builtin-${sound}`}>
      <Play className="size-4" aria-hidden /> Play built-in sound
    </Button>
  );
}
