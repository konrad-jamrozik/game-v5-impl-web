/**
 * CRPLAY, Whole screen: the Copy setup seed button of the title row of the Quick combat replay, which copies the Tactical
 * setup seed of the Quick combat it shows, from which the Quick combat simulator fights it again.
 */
import { useState } from 'react';
import { Button } from '../ui.tsx';

export function CopySetupSeedButton({ seed }: { seed: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      testId="replay-copy-setup-seed"
      tooltip="Copy the Tactical setup seed of this Quick combat; pasted into the Seed field of the Quick combat simulator, it fights the same Quick combat again, and in that of the Combat simulator V2 the Tactical combat of the same two teams"
      onClick={() => {
        void navigator.clipboard?.writeText(seed).then(
          () => setCopied(true),
          () => setCopied(false),
        );
      }}
    >
      {copied ? 'Copied' : 'Copy setup seed'}
    </Button>
  );
}
